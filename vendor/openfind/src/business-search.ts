import {useEffect, useRef, useState} from 'react';
import {api,customerId} from './api';
import type {Job, Platform, Mode} from '../shared/types';

export function useBusinessSearch(jobs: Job[], platform: Platform, mode: Mode, initial: string) {
  const [{suggestedKeywords:terms,scopeRevision},setContext]=useState<{suggestedKeywords:string[];scopeRevision?:number}>({suggestedKeywords:[]});
  const [keyword,setKeyword]=useState(initial);
  const automatic=useRef(initial);
  const successful=jobs.find(j=>j.type==='search'&&j.platform===platform&&j.source===mode&&j.status==='completed'&&j.count>0)?.keyword;
  useEffect(()=>{
    let revision=0;
    function load() {
      const request=++revision;
      api<{suggestedKeywords:string[];scopeRevision?:number}>('/harta/context').then(result=>{
        if(request===revision)setContext(result);
      }).catch(()=>{});
    }
    function changed(event:MessageEvent){
      if(event.origin===location.origin && event.source===parent && event.data?.type==='harta-scope-changed' && event.data.customerId===customerId) load();
    }
    load();
    window.addEventListener('message',changed);
    return ()=>{revision++;window.removeEventListener('message',changed);};
  },[]);
  const suggestions=[...new Set((scopeRevision?terms:[successful,...terms]).filter((s):s is string=>!!s))].slice(0,3);
  const first=initial || suggestions[0] || '';
  useEffect(()=>{
    const previous=automatic.current;
    automatic.current=first;
    setKeyword(current=>current===previous ? first : current);
  },[first]);
  return {keyword,setKeyword,suggestions};
}
