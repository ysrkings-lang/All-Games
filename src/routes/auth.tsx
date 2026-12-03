import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { pageHead } from '@/features/meta';
import { safeReturn, useAccountSession } from '@/features/auth';
import logo from '@/assets/jsk-logo.png';
import { ArrowLeft, LockKeyhole } from 'lucide-react';
import { PlatformAuth } from '@/components/auth/PlatformAuth';
export const Route=createFileRoute('/auth')({validateSearch:(s:Record<string,unknown>)=>({next:safeReturn(s['next']),admin:s['admin']===true||s['admin']==='true',...(s['signup']===true||s['signup']==='true'?{signup:true}:{})} as {next:string;admin:boolean;signup?:boolean}),head:()=>pageHead('Sign in','Sign in to your JSK Rummy player account.'),component:AuthPage});
function AuthPage(){
 const {next,admin,signup}=Route.useSearch();const navigate=useNavigate();const [mode,setMode]=useState<'login'|'signup'|'forgot'>('login');const [error,setError]=useState('');const [notice,setNotice]=useState('');const [busy,setBusy]=useState(false);
 const {user,ready}=useAccountSession();
 useEffect(()=>{if(ready&&user&&!admin&&!busy&&mode!=='forgot')void navigate({href:next});},[user,ready,busy,mode,admin,next,navigate]);
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setError('');setNotice('');setBusy(true);const f=new FormData(e.currentTarget);const email=String(f.get('email')??'').trim();const password=String(f.get('password')??'');
 try{
 if(admin){if(!/^[a-z0-9._-]{3,40}$/i.test(email))throw new Error('Enter your admin username.');const r=await supabase.auth.signInWithPassword({email:`${email.toLowerCase()}@admin.jsk.local`,password});if(r.error)throw r.error;await navigate({to:'/admin'});}
 else if(mode==='forgot'){const r=await supabase.auth.resetPasswordForEmail(email,{redirectTo:`${window.location.origin}/reset-password`});if(r.error)throw r.error;setNotice('Check your email for a password reset link.');}
 else if(mode==='signup'){const r=await supabase.auth.signUp({email,password,options:{emailRedirectTo:`${window.location.origin}/auth?next=${encodeURIComponent(next)}`,data:{display_name:String(f.get('name')??'Player')}}});if(r.error)throw r.error;if(!r.data.session)setNotice('Check your email to confirm your account, then sign in.');else await navigate({href:next});}
 else {const r=await supabase.auth.signInWithPassword({email,password});if(r.error)throw r.error;await navigate({href:next});}
 }catch(err){setError(err instanceof Error?err.message:'Unable to sign in.');}finally{setBusy(false);}}
 // Google sign-in through our own Supabase project (redirects to Google, then back here signed in).
 async function social(provider:'google'){setBusy(true);setError('');sessionStorage.setItem('jsk-return',next);const {error}=await supabase.auth.signInWithOAuth({provider,options:{redirectTo:`${window.location.origin}/auth?next=${encodeURIComponent(next)}`}});if(error){setError(error.message);setBusy(false);}}
 // One sign-in / create-account page for every game; the admin form below is separate.
 if(!admin)return <PlatformAuth next={next} startSignup={!!signup}/>;
 return <main className="min-h-dvh bg-lobby px-5 py-8"><div className="mx-auto max-w-sm"><Button asChild variant="ghost"><Link to="/"><ArrowLeft/>Lobby</Link></Button><img src={logo} alt="JSK Rummy" className="mx-auto h-44 w-44 object-contain"/><h1 className="text-center font-display text-2xl text-gold">{admin?'Admin sign in':mode==='signup'?'Create account':mode==='forgot'?'Reset password':'Welcome back'}</h1>
 {admin&&<LockKeyhole className="mx-auto mt-4 text-muted-foreground"/>}
 <form onSubmit={submit} className="mt-6 space-y-4">
 {!admin&&mode==='signup'&&<div><Label htmlFor="name">Display name</Label><Input id="name" name="name" minLength={2} maxLength={40} required autoComplete="nickname"/></div>}
 <div><Label htmlFor="email">{admin?'Username':'Email'}</Label><Input id="email" name="email" type={admin?'text':'email'} autoComplete={admin?'username':'email'} required/></div>
 {mode!=='forgot'&&<div><Label htmlFor="password">Password</Label><Input id="password" name="password" type="password" autoComplete={mode==='signup'?'new-password':'current-password'} minLength={8} required/></div>}
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}{notice&&<p role="status" className="text-sm text-success">{notice}</p>}
 <Button type="submit" className="w-full" disabled={busy}>{busy?'Please wait…':mode==='signup'?'Create account':mode==='forgot'?'Send reset link':'Sign in'}</Button></form>
 {!admin&&<><div className="my-5 flex justify-between"><Button variant="link" onClick={()=>{setMode(mode==='signup'?'login':'signup');setError('');setNotice('');}}>{mode==='signup'?'Sign in':'Create account'}</Button><Button variant="link" onClick={()=>{setMode('forgot');setError('');setNotice('');}}>Forgot password?</Button></div><div className="space-y-3"><Button className="google-signin w-full" variant="outline" disabled={busy} onClick={()=>social('google')}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>Continue with Google</Button></div></>}
 </div></main>;
}
