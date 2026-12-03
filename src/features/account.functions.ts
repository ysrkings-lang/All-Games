import { createServerFn } from '@tanstack/react-start';
import {playerSearchFilters,isMissingCustomerIdColumn} from './customer-id';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import {requireSocialOnly} from '@/game/social-policy';
import {auditNameIds} from './audit-view';
import {providersOf,tallyResults,type PlayerLogin} from './player-login';

export const accountData = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async ({context}) => {
  const {supabase,userId} = context;
  let {data:profile,error} = await supabase.from('profiles').select('*').eq('id',userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!profile) {
    const {supabaseAdmin} = await import('@/integrations/supabase/client.server');
    const result = await supabaseAdmin.from('profiles').upsert({id:userId,display_name:'Player'},{onConflict:'id',ignoreDuplicates:true}).select().single();
    if (result.error) throw new Error(result.error.message);
    profile = result.data;
    const wallet = await supabaseAdmin.from('wallets').upsert({user_id:userId},{onConflict:'user_id',ignoreDuplicates:true});
    if (wallet.error) throw new Error(wallet.error.message);
  }
  const [wallet,ledger,roles,referrals,bank,packs] = await Promise.all([
    supabase.from('wallets').select('coins').eq('user_id',userId).single(),
    supabase.from('coin_ledger').select('*').eq('user_id',userId).order('created_at',{ascending:false}).limit(30),
    supabase.from('user_roles').select('role').eq('user_id',userId),
    supabase.from('referrals').select('*').eq('referrer_id',userId).order('created_at',{ascending:false}),
    Promise.resolve({data:null,error:null}),
    supabase.from('coin_packs').select('*').eq('active',true).order('price_paise'),
  ]);
  for (const result of [wallet,ledger,roles,referrals,bank,packs]) if(result.error) throw new Error(result.error.message);
  return {profile,coins:wallet.data?.coins ?? 0,ledger:ledger.data ?? [],isAdmin:roles.data?.some(r=>r.role==='admin') ?? false,referrals:referrals.data ?? [],bank:bank.data,packs:packs.data ?? []};
});
export const updateProfile = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({name:z.string().trim().min(2).max(40)}).parse(v)).handler(async ({data,context})=>{
  const {error}=await context.supabase.from('profiles').update({display_name:data.name}).eq('id',context.userId); if(error)throw new Error(error.message); return true;
});
export const saveBank = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({holder_name:z.string().trim().min(2).max(80),account_number:z.string().regex(/^\d{9,18}$/),ifsc:z.string().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/)}).parse(v)).handler(async ({data,context})=>{
  requireSocialOnly();return false;
});
export const claimReferral = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({code:z.string().trim().toUpperCase().regex(/^[A-Z0-9]{10}$/)}).parse(v)).handler(async ({data,context})=>{
  const {supabaseAdmin} = await import('@/integrations/supabase/client.server');
  const {data:profile}=await context.supabase.from('profiles').select('created_at').eq('id',context.userId).single();
  if(!profile || Date.now()-new Date(profile.created_at).getTime()>86400000) throw new Error('Referral codes apply to new accounts only.');
  const {data:referrer,error}=await supabaseAdmin.from('profiles').select('id').eq('referral_code',data.code).maybeSingle();if(error)throw new Error(error.message);
  if(!referrer || referrer.id===context.userId)throw new Error('Invalid referral code.');
  const paid=await supabaseAdmin.from('payment_requests').select('id').eq('user_id',context.userId).eq('status','paid').limit(1); if(paid.error)throw new Error(paid.error.message);
  if(paid.data?.length)throw new Error('A referral must be linked before the first purchase.');
  const result=await supabaseAdmin.from('referrals').upsert({friend_id:context.userId,referrer_id:referrer.id},{onConflict:'friend_id',ignoreDuplicates:true});if(result.error)throw new Error(result.error.message);return true;
});
export const ADMIN_PLAYERS_PAGE_SIZE = 50;
const adminDataInput = z.object({search:z.string().trim().max(100).optional(),page:z.number().int().min(0).max(100000).optional()}).optional();
export const adminData = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>adminDataInput.parse(v)).handler(async ({context,data})=>{
  const role=await context.supabase.rpc('has_role',{_user_id:context.userId,_role:'admin'});if(role.error || !role.data)throw new Error('Admin access required.');
  const page=data?.page??0;
  // Remove characters that have a meaning inside a PostgREST or() filter, then match name (ilike) or exact player id (uuid).
  const term=(data?.search??'').replace(/[,()*%\\"]/g,' ').trim();
  const from=page*ADMIN_PLAYERS_PAGE_SIZE;
  // By name, by exact player id, or by customer ID ("YG100023" finds exactly that player). Falls back to the name search if the customer_id column is not there yet.
  const runProfiles=(f:string[])=>{const base=context.supabase.from('profiles').select('*',{count:'exact'});const filtered=term&&f.length?base.or(f.join(',')):base;return filtered.order('created_at',{ascending:false}).range(from,from+ADMIN_PLAYERS_PAGE_SIZE);};
  let profilesFirst=await runProfiles(playerSearchFilters(term,z.string().uuid().safeParse(term).success));
  if(profilesFirst.error&&isMissingCustomerIdColumn(profilesFirst.error))profilesFirst=await runProfiles([`display_name.ilike.*${term}*`]);
  const [profiles,packs,orders,referrals,banks,settings,audit]=await Promise.all([
    Promise.resolve(profilesFirst),context.supabase.from('coin_packs').select('*').order('price_paise'),context.supabase.from('payment_requests').select('*').order('created_at',{ascending:false}).limit(100),context.supabase.from('referrals').select('*').order('created_at',{ascending:false}).limit(100),Promise.resolve({data:[],error:null}),context.supabase.from('app_settings').select('*').eq('id',1).single(),context.supabase.from('admin_audit').select('*').order('created_at',{ascending:false}).limit(50)]);
  for(const r of [profiles,packs,orders,referrals,banks,settings,audit])if(r.error)throw new Error(r.error.message);
  const allRows=profiles.data??[];
  const hasMore=allRows.length>ADMIN_PLAYERS_PAGE_SIZE;
  const pageProfiles=allRows.slice(0,ADMIN_PLAYERS_PAGE_SIZE);
  // Wallets for exactly the profiles on this page.
  const ids=pageProfiles.map(p=>p.id);
  const wallets=ids.length?await context.supabase.from('wallets').select('*').in('user_id',ids):{data:[],error:null};
  if(wallets.error)throw new Error(wallets.error.message);
  // Games played and won for exactly the players on this page (a win is a result statement with result 'Won').
  const statements=ids.length?await context.supabase.from('game_result_statements').select('user_id,result').in('user_id',ids).limit(5000):{data:[],error:null};
  if(statements.error)throw new Error(statements.error.message);
  const stats=tallyResults(ids,statements.data??[]);
  // Names for the Audit tab: the acting admin and the target player of each entry.
  const nameIds=auditNameIds(audit.data??[]);
  const nameRows=nameIds.length?await context.supabase.from('profiles').select('id,display_name').in('id',nameIds):{data:[],error:null};
  if(nameRows.error)throw new Error(nameRows.error.message);
  const names:Record<string,string>=Object.fromEntries((nameRows.data??[]).map(p=>[p.id,p.display_name]));
  return {profiles:pageProfiles,wallets:wallets.data??[],stats,total:profiles.count??pageProfiles.length,page,hasMore,packs:packs.data??[],orders:orders.data??[],referrals:referrals.data??[],banks:banks.data??[],settings:settings.data,audit:audit.data??[],names};
});
/** Sign-in details (email, method, last login) for the players on one admin page. Admin only; read-only. */
export const adminPlayerLogins = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>z.object({ids:z.array(z.string().uuid()).max(ADMIN_PLAYERS_PAGE_SIZE)}).parse(v)).handler(async ({context,data})=>{
  const role=await context.supabase.rpc('has_role',{_user_id:context.userId,_role:'admin'});if(role.error || !role.data)throw new Error('Admin access required.');
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const logins:Record<string,PlayerLogin>={};
  await Promise.all(data.ids.map(async id=>{
    const r=await supabaseAdmin.auth.admin.getUserById(id);
    if(r.error||!r.data.user)return;
    const u=r.data.user;
    logins[id]={email:u.email??null,providers:providersOf(u),lastSignInAt:u.last_sign_in_at??null,createdAt:u.created_at??null};
  }));
  return logins;
});
const adminActionSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('pack'),id:z.string().uuid().optional(),label:z.string().trim().min(2).max(40),price_paise:z.number().int().min(100).max(1000000),coins:z.number().int().min(1).max(1000000),offer:z.string().max(100),active:z.boolean()}),
 z.object({action:z.literal('coins'),user_id:z.string().uuid(),amount:z.number().int().min(-100000).max(100000),reason:z.string().trim().min(3).max(200)}),
 z.object({action:z.literal('payout'),friend_id:z.string().uuid(),reference:z.string().trim().min(4).max(100)}),
 z.object({action:z.literal('settings'),bot_wait_seconds:z.literal(20),ad_coins:z.number().int().min(1).max(1000),ad_daily_limit:z.number().int().min(1).max(20)}),
]);
export type AdminActionInput = z.infer<typeof adminActionSchema>;
export const adminAction=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((v:unknown)=>adminActionSchema.parse(v)).handler(async ({context,data})=>{
 const role=await context.supabase.rpc('has_role',{_user_id:context.userId,_role:'admin'});if(role.error||!role.data)throw new Error('Admin access required.');
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 if(data.action==='coins') {const r=await supabaseAdmin.rpc('adjust_coins',{target:data.user_id,delta:data.amount,note:data.reason,actor:context.userId,ref:crypto.randomUUID()});if(r.error)throw new Error(r.error.message);return true;}
 if(data.action==='pack'||data.action==='payout')requireSocialOnly();
 if(data.action==='pack'){const {action,id,...pack}=data;const r=id?await context.supabase.from('coin_packs').update(pack).eq('id',id):await context.supabase.from('coin_packs').insert(pack);if(r.error)throw new Error(r.error.message);}
 if(data.action==='settings'){const {action,...settings}=data;const r=await context.supabase.from('app_settings').update(settings).eq('id',1);if(r.error)throw new Error(r.error.message);}
 if(data.action==='payout'){const r=await supabaseAdmin.from('referrals').update({status:'paid',transfer_reference:data.reference}).eq('friend_id',data.friend_id).eq('status','earned').select();if(r.error)throw new Error(r.error.message);if(!r.data?.length)throw new Error('Only earned rewards can be marked paid.');}
 const audit=await supabaseAdmin.from('admin_audit').insert({admin_id:context.userId,action:data.action,details:data});if(audit.error)throw new Error(audit.error.message);return true;
});
