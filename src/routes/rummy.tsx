import { createFileRoute, useNavigate } from '@tanstack/react-router';
import {JoinRoomBox} from '@/components/JoinRoomBox';
import { useState,useEffect } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useAccountSession } from '@/features/auth';
import { accountOptions } from '@/features/account-query';
import { claimReferral } from '@/features/account.functions';
import { supabase } from '@/integrations/supabase/client';
import { HomeLayout,type GameCategory } from '@/components/home/HomeLayout';
export const Route=createFileRoute('/rummy')({head:()=>({meta:[{title:'JSK Rummy — Play Rummy Online'},{name:'description',content:'Play authentic 13-card Indian Rummy: Points, Pool and Deals, online or in private friends rooms.'},{property:'og:title',content:'JSK Rummy'},{property:'og:type',content:'website'}]}),component:RummyHome});
function RummyHome(){const navigate=useNavigate();const {user,ready}=useAccountSession();const account=useQuery({...accountOptions,enabled:!!user});const query=useQueryClient();const [message,setMessage]=useState('');
 const balance=user&&account.data?account.data.coins:null;
 useEffect(()=>{const next=sessionStorage.getItem('jsk-return');if(next&&next!=='/'&&next.startsWith('/')&&!next.startsWith('//')){sessionStorage.removeItem('jsk-return');void navigate({href:next});}},[user?.id]);
 async function logout(){await query.cancelQueries();query.clear();const r=await supabase.auth.signOut();if(r.error){setMessage(r.error.message);return;}await navigate({to:'/auth',search:{next:'/',admin:false},replace:true});}
 function openGame(c:GameCategory){void navigate({to:'/play/$game',params:{game:c}});}
 return <HomeLayout signedIn={!!user} ready={ready} name={account.data?.profile.display_name} coins={balance} onLogout={logout} onPlay={openGame} joinRow={<JoinRoomBox/>} message={message||account.error?.message||undefined}/>;
}
