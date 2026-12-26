import {useEffect, useState} from 'react';
import {api,customerId} from './api';

export function useBusinessSearch(initial: string) {
  const [suggestions,setSuggestions]=useState<string[]>([]);
  // Null means untouched. Even an empty string is an intentional edit.
  const [draft,setKeyword]=useState<string|null>(null);
  useEffect(()=>{
    let revision=0;
    function load() {
      const request=++revision;
      api<{suggestedKeywords:string[]}>('/harta/context').then(result=>{
        if(request===revision)setSuggestions(result.suggestedKeywords);
      }).catch(()=>{});
    }
    function changed(event:MessageEvent){
      if(event.origin===location.origin && event.source===parent && event.data?.type==='harta-scope-changed' && event.data.customerId===customerId) load();
    }
    load();
    window.addEventListener('message',changed);
    return ()=>{revision++;window.removeEventListener('message',changed);};
  },[]);
  const keyword=draft ?? (initial || suggestions[0] || '');
  return {keyword,setKeyword,suggestions};
}
