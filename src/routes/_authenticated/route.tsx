import { createFileRoute, Outlet, redirect, useRouterState } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { WalletNotice } from '@/components/wallet/WalletNotice';
import { PresenceBridge } from '@/features/social/presence';
export const Route=createFileRoute('/_authenticated')({ssr:false,beforeLoad:async ({location})=>{
 const {data,error}=await supabase.auth.getUser();if(error||!data.user)throw redirect({to:'/auth',search:{next:location.href,admin:false}});
},component:Layout});
// The one-time wallet notice is never shown over a game table (the tables use the whole screen).
function Layout(){const path=useRouterState({select:s=>s.location.pathname});const onTable=/^\/(room\/|table|teenpatti\/table)/.test(path);return <><PresenceBridge/>{!onTable&&<WalletNotice signedIn/>}<Outlet/></>;}
