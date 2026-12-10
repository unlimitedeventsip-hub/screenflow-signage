import test from 'node:test';
import assert from 'node:assert/strict';
import {liveImages,adjacentSlide} from '../src/live-slides.js';
const state={assets:[{id:'a',kind:'image',enabled:true},{id:'b',kind:'image',enabled:true},{id:'c',kind:'video',enabled:true},{id:'d',kind:'image',enabled:false}],items:[{playlist_id:'p',asset_id:'a',position:2},{playlist_id:'p',asset_id:'b',position:1},{playlist_id:'p',asset_id:'b',position:3},{playlist_id:'p',asset_id:'c',position:4}]};
test('only enabled images; playlist order without duplicates',()=>{assert.deepEqual(liveImages(state,'p').map(x=>x.id),['b','a']);assert.deepEqual(liveImages(state,'').map(x=>x.id),['a','b']);});
test('manual navigation clamps at bounds',()=>{const slides=liveImages(state,'p');assert.equal(adjacentSlide(slides,'b',-1).id,'b');assert.equal(adjacentSlide(slides,'b',1).id,'a');assert.equal(adjacentSlide(slides,'a',1).id,'a');assert.equal(adjacentSlide([],null,1),null);});
