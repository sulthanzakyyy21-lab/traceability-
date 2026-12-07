const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'test-only-isolated-unit-suite';
const pool = require('../server/db');
const router = require('../server/review/router');
const users = {1:{id:1,username:'staff1',role:'produksi',job_level:'staff',is_active:1},2:{id:2,username:'spv2',role:'produksi',job_level:'spv',is_active:1},3:{id:3,username:'qc3',role:'qc',job_level:'manager',is_active:1}};
test('HTTP: baca tanpa mutasi, scope, revisi usang, verifikasi independen dan rollback audit',async t=>{
  let row=null, saved=null, audit=0, broken=false, box=1;
  const conn={beginTransaction:async()=>{saved=row&&{...row};},release(){},commit:async()=>{},rollback:async()=>{row=saved;},
    query:async(sql,p)=>{
      if(sql.startsWith('INSERT INTO division_reviews')){ row ||= {unit_id:'packing',version:0,status:'draft',digest:null};return [{}]; }
      if(sql.startsWith('SELECT * FROM division_reviews'))return [row?[row]:[]];
      if(sql.startsWith('SELECT * FROM `packing_tower_1`'))return [[{id:1,ok_box:box}]];
      if(sql.startsWith('SELECT'))return [[]];
      if(sql.startsWith('UPDATE division_reviews')){row={...row,status:p[0],digest:p[1],submitted_by:p[2],reviewer:p[3],version:row.version+1};return [{}];}
      if(sql.includes('INSERT INTO `audit_logs`')){if(broken)throw Error('simulated');audit++;return [{insertId:audit}];}
      throw Error('unexpected query');
    }};
  t.mock.method(pool,'query',async(_sql,[id])=>[users[id]?[users[id]]:[]]);t.mock.method(pool,'getConnection',async()=>conn);
  const app=express();app.use(express.json());app.use('/api/review',router);
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
  const base=`http://127.0.0.1:${server.address().port}/api/review`,ctx={batch:'12',tahun:2026,tower:'1'};
  const request=(id,body)=>fetch(base+(body?'/packing':'?'+new URLSearchParams(ctx)),{method:body?'POST':'GET',headers:{...(id?{Authorization:'Bearer '+jwt.sign({id,role:'admin'},process.env.JWT_SECRET)}:{}),'Content-Type':'application/json'},body:body?JSON.stringify({...ctx,...body}):undefined});
  const first=async id=>(await(await request(id)).json()).sections[0];
  assert.equal((await request(null)).status,401);const own=await first(1);assert.equal(own.status,'draft');assert.equal(row,null);
  assert.equal((await first(3)).rows,undefined); assert.equal((await request(3,{action:'submit',revision:own.revision})).status,403);
  box++;assert.equal((await request(1,{action:'submit',revision:own.revision})).status,409);
  const rev=(await first(1)).revision;assert.equal((await request(1,{action:'submit',revision:rev})).status,200);
  assert.equal((await request(1,{action:'submit',revision:rev})).status,409);const submitted=await first(2);
  broken=true;assert.equal((await request(2,{action:'verify',revision:submitted.revision})).status,503);assert.equal(row.status,'submitted');
  broken=false;assert.equal((await request(2,{action:'verify',revision:submitted.revision})).status,200);
  assert.equal((await first(3)).status,'verified');box++;assert.equal((await first(3)).status,'draft');assert.equal(audit,2);
});
