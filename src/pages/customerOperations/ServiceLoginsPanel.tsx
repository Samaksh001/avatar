import React,{FormEvent,useEffect,useState} from 'react';
import {getToken} from '../../data/repositories/iamRepo';
import {cloudCsrfHeader} from '../../lib/cloudCsrfHeader';
import {Link} from 'react-router-dom';
import {ReasonForm} from './serviceBits';

type Row=Record<string,any>;
async function api(path:string,init?:RequestInit){const token=getToken(),response=await fetch(`/api/service-logins${path}`,{...init,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`} :{}),...cloudCsrfHeader()}}),body=await response.json().catch(()=>({}));if(!response.ok||body.ok===false)throw new Error(body.error||'Request failed');return body;}
const roleLabel=(role:string)=>role==='REGISTRAR'?'Registrar':role==='ADMIN'?'Admin':'Service centre';
const blank={name:'',login:'',password:'',role:'SERVICE_CENTRE',centreId:'',mobile:''};

export default function ServiceLoginsPanel({centres}:{centres:Row[]}){
  const [rows,setRows]=useState<Row[]>([]),[form,setForm]=useState(blank),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[pass,setPass]=useState<number|null>(null);
  const active=centres.filter((c)=>c.active);
  const load=async()=>{try{setRows((await api('')).rows||[]);setError('');}catch(e:any){setError(e.message);}};
  useEffect(()=>{load();},[]);
  const say=(text:string)=>{setNotice(text);setError('');};
  const create=async(event:FormEvent)=>{event.preventDefault();if(busy)return;setBusy(true);try{await api('',{method:'POST',body:JSON.stringify({...form,centreId:form.role==='SERVICE_CENTRE'?Number(form.centreId):null})});say(`Login ${form.login.trim().toLowerCase()} made. Give the person the login name and password; they sign in on the Service app.`);setForm(blank);await load();}catch(e:any){setError(e.message);}finally{setBusy(false);}};
  const change=async(row:Row,patch:Row,done:string)=>{try{await api(`/${row.id}`,{method:'POST',body:JSON.stringify(patch)});say(done);await load();}catch(e:any){setError(e.message);}};
  const savePassword=async(row:Row,password:string)=>{await api(`/${row.id}`,{method:'POST',body:JSON.stringify({password})});setPass(null);say(`Password for ${row.login} changed. Their phone asks for it at the next sign-in.`);await load();};
  return <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
    <div className="card overflow-hidden"><div className="border-b border-[var(--border)] p-3"><h2 className="font-semibold">Service app logins</h2><p className="text-xs text-[var(--text-3)]">A centre login sees only its own centre's complaints, stock and account. It cannot open this website. They sign in at <a className="font-semibold underline" href="/s" target="_blank" rel="noreferrer">{window.location.origin}/s</a>.</p></div>
      {(error||notice)&&<div className={`m-3 rounded-lg border px-3 py-2 text-sm ${error?'border-red-200 bg-red-50 text-red-700':'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{error||notice}{/switched off on this|switched off\. Ask/i.test(error)&&<> <Link className="font-semibold underline" to="/settings">Open Settings</Link></>}</div>}
      <div className="overflow-auto"><table className="w-full text-sm"><thead className="bg-[var(--surface-2)] text-left text-xs uppercase text-[var(--text-3)]"><tr><th className="p-3">Person</th><th className="p-3">Works for</th><th className="p-3">Last sign-in</th><th className="p-3">Action</th></tr></thead><tbody>{rows.length?rows.map((row)=><tr key={row.id} className={`border-t border-[var(--border)] ${row.active?'':'opacity-60'}`}>
        <td className="p-3"><div className="font-medium">{row.name}</div><div className="font-mono text-xs text-[var(--text-4)]">{row.login}</div></td>
        <td className="p-3">{row.editable&&row.active?<select className="input w-full min-w-[12rem]" value={row.role==='REGISTRAR'?'REGISTRAR':String(row.centreId||'')} onChange={(e)=>{const v=e.target.value;change(row,v==='REGISTRAR'?{role:'REGISTRAR'}:{role:'SERVICE_CENTRE',centreId:Number(v)},v==='REGISTRAR'?`${row.login} is now a registrar (sees every centre).`:`${row.login} now works for ${active.find((c)=>String(c.id)===v)?.ledger_name||'that centre'}.`);}}>{!row.centreId&&row.role==='SERVICE_CENTRE'&&<option value="">Choose centre</option>}<option value="REGISTRAR">Registrar: every centre</option>{active.map((c)=><option key={c.id} value={c.id}>{c.ledger_name}</option>)}</select>:<span>{row.role==='SERVICE_CENTRE'?row.centreName||'No centre chosen':roleLabel(row.role)}</span>}{!row.active&&<div className="text-xs text-[var(--text-4)]">Switched off</div>}</td>
        <td className="p-3 text-xs text-[var(--text-3)]">{row.lastSignIn?new Date(row.lastSignIn).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'Not yet'}</td>
        <td className="p-3">{pass===row.id?<ReasonForm title={`New password for ${row.login}`} label="New password" button="Change password" onSave={(text)=>savePassword(row,text)} onCancel={()=>setPass(null)}/>:row.editable?<div className="flex flex-wrap gap-1"><button className="btn-outline text-xs" onClick={()=>setPass(row.id)}>Change password</button>{row.active?<button className="btn-outline text-xs" onClick={()=>window.confirm(`Switch off ${row.login}? Their phone stops syncing until you switch it back on.`)&&change(row,{active:false},`${row.login} switched off.`)}>Switch off</button>:<button className="btn-outline text-xs" onClick={()=>change(row,{active:true},`${row.login} switched back on.`)}>Switch on</button>}</div>:<span className="text-xs text-[var(--text-4)]">Office staff: change on the People page</span>}</td>
      </tr>):<tr><td colSpan={4} className="p-6 text-center text-[var(--text-3)]">No Service app logins yet. Make one with the form.</td></tr>}</tbody></table></div>
    </div>
    <form className="card h-fit space-y-3 p-4" onSubmit={create}><div><h2 className="font-semibold">New Service app login</h2><p className="mt-1 text-xs text-[var(--text-3)]">For a centre's electrician or for the person who registers complaints.</p></div>
      <label className="block text-xs font-medium">Name<input required className="input mt-1 w-full" value={form.name} onChange={(e)=>setForm({...form,name:e.target.value})} placeholder="Deepak (Jaipur)"/></label>
      <label className="block text-xs font-medium">Login name<input required className="input mt-1 w-full" value={form.login} onChange={(e)=>setForm({...form,login:e.target.value})} placeholder="deepak01" autoCapitalize="none" autoComplete="off"/></label>
      <label className="block text-xs font-medium">Password<input required minLength={8} className="input mt-1 w-full" value={form.password} onChange={(e)=>setForm({...form,password:e.target.value})} autoComplete="new-password"/></label>
      <label className="block text-xs font-medium">Works for<select required className="input mt-1 w-full" value={form.role==='REGISTRAR'?'REGISTRAR':form.centreId} onChange={(e)=>setForm(e.target.value==='REGISTRAR'?{...form,role:'REGISTRAR',centreId:''}:{...form,role:'SERVICE_CENTRE',centreId:e.target.value})}><option value="">Choose a centre</option><option value="REGISTRAR">Registrar: every centre</option>{active.map((c)=><option key={c.id} value={c.id}>{c.ledger_name}</option>)}</select></label>
      <label className="block text-xs font-medium">Mobile (optional)<input className="input mt-1 w-full" value={form.mobile} onChange={(e)=>setForm({...form,mobile:e.target.value})} inputMode="tel"/></label>
      <button className="btn-primary w-full" disabled={busy}>{busy?'Making…':'Make login'}</button>
    </form>
  </div>;
}
