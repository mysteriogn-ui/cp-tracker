'use strict';
importScripts('gvg-core.js?v=stage4-1');
self.onmessage=e=>{const {orgs,pins,modes,budget}=e.data;for(const mode of modes){self.postMessage({type:'progress',mode});try{self.postMessage({type:'result',result:GVG.run(orgs,mode,pins,budget)});}catch(err){self.postMessage({type:'failure',mode,error:err.message});}}self.postMessage({type:'done'});};
