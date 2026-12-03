import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useRouter } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
const AuthContext=createContext<{user:User|null;ready:boolean}>({user:null,ready:false});
export function AuthProvider({children}:{children:ReactNode}){
 const [user,setUser]=useState<User|null>(null);const [ready,setReady]=useState(false);const router=useRouter();const query=useQueryClient();
 useEffect(()=>{
  let mounted=true;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
   if(event!=='SIGNED_IN'&&event!=='SIGNED_OUT'&&event!=='USER_UPDATED'&&event!=='PASSWORD_RECOVERY')return;
   setUser(session?.user??null);setReady(true);
   if(event==='SIGNED_OUT')query.clear();
   void router.invalidate();if(event!=='SIGNED_OUT')void query.invalidateQueries();
  });
  void supabase.auth.getUser().then(({data})=>{if(mounted){setUser(data.user);setReady(true);}});
  return ()=>{mounted=false;subscription.unsubscribe();};
 },[router,query]);
 return <AuthContext.Provider value={{user,ready}}>{children}</AuthContext.Provider>;
}
export const useAccountSession=()=>useContext(AuthContext);
export function safeReturn(value:unknown):string {return typeof value==='string'&&value.startsWith('/')&&!value.startsWith('//')&&!value.includes('\\')?value:'/';}
