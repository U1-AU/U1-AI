import {test} from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {assertCommandPlatform} from '../server/sandbox.js';
const require=createRequire(import.meta.url);const {profilePaths,backendPath}=require('../electron/platform.cjs');
test('Windows profile and PATH stay native, Mac data paths remain unchanged',()=>{
 const win=profilePaths({platform:'win32',home:'C:\\Users\\Sample',appData:'C:\\Users\\Sample\\AppData\\Roaming'});
 assert.equal(win.data,'C:\\Users\\Sample\\AppData\\Roaming\\U1 AI\\data');assert.equal(win.log,'C:\\Users\\Sample\\AppData\\Roaming\\U1 AI\\Logs\\U1 AI.log');
 assert.equal(profilePaths({platform:'win32',home:'C:\\Users\\Sample',other:'D:\\isolated'}).data,'D:\\isolated');
 assert.equal(backendPath({platform:'win32',inherited:'C:\\Windows;C:\\Tools'}),'C:\\Windows;C:\\Tools');
 assert.equal(profilePaths({platform:'darwin',home:'/Users/example'}).data,'/Users/example/Library/Application Support/Aether/data');
 assert.match(backendPath({platform:'darwin',home:'/Users/example'}),/\/opt\/homebrew/);
});
test('Windows command execution refuses even when network is permitted',()=>{assert.throws(()=>assertCommandPlatform('win32'),/verified Windows sandbox/);assert.doesNotThrow(()=>assertCommandPlatform('darwin'));});
