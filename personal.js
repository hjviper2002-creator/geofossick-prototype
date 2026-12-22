/* GeoFossick personal store (v=20261222d). One local IndexedDB database, 'fossick-personal', on this phone only:
   finds, visits, stamps (worked ground) and routes. No network code in this file: nothing is sent anywhere,
   nothing goes to localStorage or the service worker cache. No listeners, no polling. */
(function(){
'use strict';
var DBN='fossick-personal',DBV=2,KEYS={finds:'find_id',visits:'visit_id',stamps:'stamp_id',routes:'route_id',favlists:'list_id',favspots:'spot_id'},dbp=null; /* v2 (20261216b): favourite lists, additive upgrade */
function open(){if(dbp)return dbp;
  dbp=new Promise(function(res,rej){var q=indexedDB.open(DBN,DBV);
    q.onupgradeneeded=function(){var d=q.result;Object.keys(KEYS).forEach(function(s){if(!d.objectStoreNames.contains(s)){var os=d.createObjectStore(s,{keyPath:KEYS[s]});if(s==='stamps')os.createIndex('ref','ref_id');}});};
    q.onsuccess=function(){res(q.result);};q.onerror=function(){dbp=null;rej(q.error);};});
  return dbp;}
function req(r){return new Promise(function(res,rej){r.onsuccess=function(){res(r.result);};r.onerror=function(){rej(r.error);};});}
function all(s){return open().then(function(d){return req(d.transaction(s).objectStore(s).getAll());});}
function get(s,k){return open().then(function(d){return req(d.transaction(s).objectStore(s).get(k));});}
/* ops: [{s:'finds',put:obj} | {s:'stamps',del:key}] in one transaction */
function write(ops){return open().then(function(d){var names=[];ops.forEach(function(o){if(names.indexOf(o.s)<0)names.push(o.s);});
  return new Promise(function(res,rej){var t=d.transaction(names,'readwrite');ops.forEach(function(o){var os=t.objectStore(o.s);if(o.put)os.put(o.put);else os.delete(o.del);});
    t.oncomplete=function(){res(ops.length);};t.onerror=function(){rej(t.error);};t.onabort=function(){rej(t.error);};});});}
var B32='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/* ULID: 48-bit ms timestamp + 80 random bits, Crockford base32, 26 chars */
function ulid(t){t=t==null?Date.now():t;var s='';for(var i=0;i<10;i++){s=B32[t%32]+s;t=Math.floor(t/32);}var r=crypto.getRandomValues(new Uint8Array(16));for(var j=0;j<16;j++)s+=B32[r[j]&31];return s;}
window.gfPersonal={DB:DBN,open:open,all:all,get:get,write:write,ulid:ulid};
})();
