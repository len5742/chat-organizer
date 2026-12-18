import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CatalogStore } from '../store.mjs';
import { createOrganizerServer } from '../server.mjs';

const run = (0,eval)(await readFile(new URL('../maintenance-workflow.js',import.meta.url),'utf8'));
const response = structuredContent => ({ structuredContent, content: [] });
const chat = (id, fields={}) => ({ id:'chatgpt:chat:'+id, sourceId:id, source:'chatgpt', kind:'chat',
  title:'Saved '+id, updatedAt:'2021-01-01T00:00:00.000Z', ...fields });
const entry = (id, fields={}) => ({ id, kind:'chatgpt', title:'Current '+id, updatedAt:1755555500, ...fields });
const page = (threads=[],nextCursor=null) => ({threads,nextCursor});

async function fixture(saved, options, check) {
  const store=new CatalogStore(':memory:');
  if(saved.length)store.importInventory({items:saved,coverage:'test only'});
  const server=createOrganizerServer(store,'stdio',{recentCollector:async()=>({
    observations:options.observations??[],localProjects:options.localProjects??[],projectAliases:options.aliases??[],
    errors:[],exceptions:[],counts:{},coverage:{}
  })});
  const client=new Client({name:'listing-tests',version:'1.0.0'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  const reads=[],pages=[],waits=[];
  try {
    await server.connect(b);
    await client.connect(a);
    const service=name=>args=>client.callTool({name,arguments:args});
    const tools={
      mcp__chat_organizer__get_connection_status:service('get_connection_status'),
      mcp__chat_organizer__get_inventory:service('get_inventory'),
      mcp__chat_organizer__maintain_catalog:service('maintain_catalog'),
      mcp__codex_app__list_projects:async()=>response({projects:options.projects??[]}),
      mcp__codex_app__list_threads:async args=>{
        if(!args.mode)return response({threads:options.recent??[],pinnedThreads:[],unavailableHosts:options.unavailableHosts??[]});
        pages.push(args);
        assert.equal(args.mode,'history');
        assert.equal(args.limit,50);
        assert.equal(typeof args.archived,'boolean');
        if(args.source==='codex'&&args.hostId==='local')return response(options.local?.(args)??page());
        return response(options.list?.(args)??page());
      },
      mcp__codex_app__read_thread:async args=>{
        reads.push(args);
        assert.equal(args.includeTurns,false);
        return response(options.read?.(args)??{thread:entry(args.threadId)});
      }
    };
    if(options.bothReaders)tools.mcp__codex_app__list_archived_threads=async()=>{throw Error('Unexpected legacy listing')};
    const update=(opts={})=>run(tools,{mode:'recent',recentOnly:true,wait:async ms=>waits.push(ms),...opts});
    await check({store,update,reads,pages,waits,items:()=>store.snapshot().items});
  }finally{await client.close();await server.close();store.close();}
}

test('Update now builds a fresh catalog using current history and supplemental projects, then replays safely',async()=>{
  const cloud='g-p-'+'e'.repeat(32);
  const row={id:'codex:chat:sample',sourceId:'sample',kind:'chat',source:'codex',hostId:'local',title:'Local chat',
    evidence:'local_index',outcome:'found',projectId:'linked',observedAt:new Date().toISOString()};
  await fixture([],{
    bothReaders:true,projects:[{projectKind:'chatgpt',projectId:cloud,label:'Cloud project'}],
    observations:[row],localProjects:[{projectId:'linked',label:'Backing'},{projectId:'empty',label:'Empty project'}],
    aliases:[{sourceId:'linked',hostId:'local',chatgptProjectId:cloud}],
    list:({archived,cursor})=>archived?page([entry('archived')]):cursor?page([entry('older')]):page([entry('new',{projectId:cloud})],'second')
  },async({store,items,update,pages})=>{
    const result=await update();
    assert.deepEqual(result.errors,[]);
    assert.equal(result.sources.chatgptActiveHistory,2);
    assert.equal(result.sources.limitedHistory,undefined);
    assert.equal(pages.filter(p=>p.source==='chatgpt'&&!p.archived).length,2);
    assert.equal(store.snapshot().lastImport,null);
    assert.equal(items().length,5);
    assert.ok(items().some(t=>t.title==='Empty project'));
    assert.ok(items().every(t=>t.category==='Uncategorized'&&!t.focused));
    assert.equal(items().find(i=>i.sourceId===cloud).projectAliases[0].sourceId,'linked');
    assert.equal(items().find(i=>i.sourceId==='sample').projectId,'linked');
    assert.equal((await update()).added,0);
    assert.equal(items().length,5);
  });
});

test('history follows every cursor on both lists and reconciles by ID, preserving organization',async()=>{
  const old=chat('old');
  const before=Array.from({length:50},(_,i)=>entry('sample-'+i));
  await fixture([old,chat('gone'),chat('gap')],{
    projects:[{projectId:'project-1',projectKind:'chatgpt',label:'Sample project'}],
    recent:[entry('sample-0'),entry('gone')],
    list:({archived,cursor})=>archived
      ? cursor?page([entry('gone')]):page([entry('elsewhere')],'B')
      : cursor?page([entry('old',{projectId:'project-1',isWork:true}),entry('new',{isWork:false}),entry('sample-0')]):page(before,'A')
  },async({store,update,reads,pages,items,waits})=>{
    store.setCategory({id:old.id,category:'Travel',expectedRevision:store.snapshot().revision});
    store.setFocus({id:old.id,focused:true,expectedRevision:store.snapshot().revision});
    const start=store.snapshot().items.find(t=>t.id===old.id);
    const r=await update();
    assert.deepEqual(r.errors,[]);
    assert.equal(r.complete,true);
    assert.equal(r.sources.chatgptActiveHistory,52);
    assert.equal(r.sources.chatgptArchiveHistory,2);
    assert.equal(r.sources.historyDiscrepancies,1);
    assert.deepEqual(pages.filter(t=>t.cursor).map(x=>x.cursor),['A','B']);
    assert.deepEqual(reads.map(t=>t.threadId),['gap']);
    assert.deepEqual(waits,[2000]);
    const saved=items().find(t=>t.id===old.id);
    assert.equal(saved.title,'Current old');
    assert.equal(saved.category,start.category);
    assert.equal(saved.focused,true);
    assert.equal(saved.projectId,'project-1');
    assert.equal(items().filter(t=>t.sourceId==='sample-0').length,1);
    assert.ok(items().some(t=>t.sourceId==='new'));
    assert.ok(!items().some(t=>t.sourceId==='gone'));
    assert.equal(store.maintenanceState().counts.archived,1);
    await update();
    assert.equal(reads.length,1);
  });
});

test('a single unreadable ID allows the next check, an unavailable host pauses the batch', async()=>{
  await fixture([chat('a'),chat('b'),chat('c')],{read:({threadId})=>{
    if(threadId==='a')throw Error('No Codex thread found. Hosts without a readable match: local, durable');
    throw Error('Could not determine whether chat exists. Unavailable or failed hosts: durable');
  }},async({update,items,reads})=>{
    const r=await update();
    assert.deepEqual(reads.map(t=>t.threadId),['a','b']);
    assert.equal(r.sources.recentVerificationPending,1);
    assert.equal(items().length,3);
    assert.equal(r.exceptions.filter(e=>e.reason==='verification_failed').length,2);
  });
});

test('a later rate limit also prevents lookups for an earlier source', async()=>{
  await fixture([chat('old')],{local:()=>{throw Error('429 too many requests');}},async({update,reads,items})=>{
    const r=await update();
    assert.equal(r.complete,false);
    assert.equal(reads.length,0);
    assert.equal(r.sources.recentVerificationPending,1);
    assert.equal(items().length,1);
  });
});

test('a local archive is read separately and an explicit local project outranks a blank history project',async()=>{
  const local=id=>({...chat(id),source:'codex',id:'codex:chat:'+id,hostId:'local'});
  const localRow=id=>({...entry(id),kind:'codex',hostId:'local',projectId:null});
  const saved={...local('here'),projectId:'test-folder'};
  await fixture([saved,local('away')],{
    observations:[{...saved,observedAt:new Date().toISOString(),evidence:'local_index',outcome:'found'}],
    local:args=>page([localRow(args.archived?'away':'here')])
  },async({update,items,reads})=>{
    const r=await update();
    assert.equal(r.complete,true);
    assert.equal(r.sources.localArchiveHistory,1);
    assert.equal(items().length,1);
    assert.equal(items()[0].projectId,'test-folder');
    assert.equal(reads.length,0);
  });
});

test('a dry run counts gaps without modifying the saved catalog or reading individual chats',async()=>{
  await fixture([chat('absent')],{list:args=>args.archived?page():page([entry('new')])},
    async({update,items,reads,store})=>{
      const before=store.maintenanceState();
      const r=await update({dryRun:true});
      assert.equal(r.complete,true);
      assert.equal(r.sources.historyDiscrepancies,1);
      assert.equal(reads.length,0);
      assert.deepEqual(store.maintenanceState(),before);
      assert.deepEqual(items().map(t=>t.sourceId),['absent']);
    });
});

for(const [label,badPage] of [
  ['a repeated cursor',()=>page([entry('wrong')],'repeat')],
  ['a sidebar response',()=>({...page([entry('kept')]),pinnedThreads:[]})],
  ['a failed page',()=>{throw Error('Archive unavailable');}],
  ['a wrong source',()=>page([entry('kept',{kind:'codex',hostId:'local'})])],
  ['an inconsistent archive flag',()=>page([entry('kept',{archived:false})])],
  ['a missing cursor field',()=>({threads:[entry('kept')]})],
  ['a contradictory status',()=>page([entry('kept')])]
])test('retain saved data and skip checks after '+label,async()=>{
  await fixture([chat('kept'),chat('unknown')],{list:args=>args.archived?badPage():page([entry('kept')])},
    async({update,items,reads})=>{
      const report=await update();
      assert.equal(report.complete,false);
      assert.ok(report.errors.length);
      assert.equal(reads.length,0);
      assert.deepEqual(items().map(x=>x.title).sort(),['Saved kept','Saved unknown']);
    });
});

test('remote archives use host scope, identifier-only titles never create duplicates or replace real names',async()=>{
  const id='aa111111-1111-1111-1111-111111111111';
  const remote=sourceId=>({id:'codex:chat:'+sourceId,sourceId,source:'codex',kind:'chat',title:'Known '+sourceId,hostId:'durable'});
  const named=remote('archived');
  await fixture([remote(id),named],{list:({hostId,archived})=>!hostId?page():page((archived?['archived']:[id,'bb111111-1111-1111-1111-111111111111']).map(x=>({kind:'codex',id:x,title:x,hostId})))},
    async({update,pages,reads,items})=>{
      const r=await update();
      assert.equal(r.complete,true);
      assert.equal(r.sources.unnamedRemoteSkipped,1);
        assert.equal(r.sources.unnamedRemoteTotal,2);
        assert.equal(r.sources.unnamedRemoteSaved,1);
      assert.deepEqual(pages.filter(t=>t.hostId==='durable').map(t=>t.archived),[false,true]);
      assert.equal(reads.length,0);
      assert.deepEqual(items().map(t=>t.title),['Known '+id]);
    });
});

test('a missing active page cannot hide a saved chat or turn a cache hit into current evidence',async()=>{
  await fixture([chat('absent')],{list:({cursor,archived})=>{
    if(archived)return page();
    if(cursor)throw new Error('source unavailable');
    return page([entry('other')],'A');
  },observations:[{...chat('absent',{title:'Stale title'}),evidence:'chatgpt_cache',outcome:'found',observedAt:new Date().toISOString()}]},
  async({update,items,reads})=>{
    const r=await update();
    assert.equal(r.complete,false);
    assert.equal(reads.length,0);
    assert.deepEqual(items().map(t=>t.title),['Saved absent']);
  });
});

test('ambiguous misses stay visible and follow the six hour verification interval',async()=>{
  await fixture([chat('absent')],{read:()=>{throw new Error('No Codex thread found for threadId: absent. Hosts without a readable match: local, durable');}},
    async({update,items,reads})=>{
      const r=await update();
      assert.equal(r.exceptions[0].reason,'verification_failed');
      assert.equal(items().length,1);
      const second=await update();
      assert.equal(reads.length,1);
      assert.equal(second.sources.recentVerificationPending,1);
      assert.equal(second.exceptions[0].reason,'verification_pending');
    });
});

test('only eight gaps are read, even across years of saved history', async()=>{
  await fixture(Array.from({length:10},(_,i)=>chat('gap-'+i)),{},async({update,reads,items})=>{
    const r=await update();
    assert.equal(reads.length,8);
    assert.equal(r.sources.recentVerificationPending,2);
    assert.equal(items().length,10);
    assert.ok(r.exceptions.every(e=>e.reason==='verification_pending'));
  });
});

test('a throttled source halts listing work and cannot trigger individual lookups', async()=>{
  await fixture([chat('old')],{list:()=>{throw new Error('429 too many requests');}},async({update,pages,reads,items})=>{
    const r=await update();
    assert.equal(r.complete,false);
    assert.equal(pages.length,1);
    assert.equal(reads.length,0);
    assert.equal(items().length,1);
  });
});

test('the saved project survives a blank or unknown history project and an older timestamp',async()=>{
  const saved=[chat('example',{projectId:'known',updatedAt:'2026-05-01T00:00:00.000Z'}),chat('example-2',{projectId:'known'})];
  await fixture(saved,{list:args=>args.archived?page():page([entry('example',{projectId:null}),entry('example-2',{projectId:'g-nonproject'})])},async({update,items})=>{
    const r=await update();
    assert.equal(r.complete,true);
    assert.equal(r.moved,0);
    assert.ok(items().every(t=>t.projectId==='known'));
    assert.equal(items().find(t=>t.sourceId==='example').updatedAt,'2026-05-01T00:00:00.000Z');
  });
});
