import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { RefreshCw, Search, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';

const formatDate = value => value ? new Date(value).toLocaleString() : 'No sign-in recorded';
const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, character => character.toUpperCase());

export default function AdminUsersPanel({ canManage }) {
  const [users,setUsers]=useState([]),[search,setSearch]=useState(''),[filter,setFilter]=useState('all');
  const [reasons,setReasons]=useState({}),[loading,setLoading]=useState(true),[busy,setBusy]=useState('');
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const loadUsers=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const params=new URLSearchParams();if(search.trim())params.set('search',search.trim());if(filter!=='all')params.set('status',filter);
      const result=await apiRequest('/api/admin/users?'+params.toString());setUsers(result.users||[]);
    }catch(err){setError(err.message||'The user directory could not be loaded.');}
    finally{setLoading(false);}
  },[search,filter]);
  useEffect(()=>{loadUsers();},[loadUsers]);
  async function suspend(user){
    const reason=(reasons[user.id]||'').trim();if(reason.length<10){setError('Enter a clear reason of at least 10 characters before suspending.');return;}
    if(!window.confirm('Suspend '+user.email+'? Existing sessions will be revoked immediately.'))return;
    setBusy(user.id);setError('');setNotice('');
    try{const result=await apiRequest('/api/admin/users/'+user.id+'/suspend',{method:'PATCH',body:JSON.stringify({reason})});setNotice(result.message);setReasons(v=>({...v,[user.id]:''}));await loadUsers();}
    catch(err){setError(err.message||'The account could not be suspended.');}finally{setBusy('');}
  }
  async function restore(user){
    if(!window.confirm('Restore '+user.email+'? The user must sign in again.'))return;
    setBusy(user.id);setError('');setNotice('');
    try{const result=await apiRequest('/api/admin/users/'+user.id+'/restore',{method:'PATCH',body:JSON.stringify({})});setNotice(result.message);await loadUsers();}
    catch(err){setError(err.message||'The account could not be restored.');}finally{setBusy('');}
  }
  async function permanentlyDelete(user){
    const reason=(reasons[user.id]||'').trim();if(reason.length<10){setError('Enter a clear deletion reason of at least 10 characters.');return;}
    if(!window.confirm('PERMANENT ACTION\n\nDelete '+user.email+' from Neon Auth and anonymize retained platform records? This cannot be undone or restored.'))return;
    setBusy(user.id);setError('');setNotice('');
    try{const result=await apiRequest('/api/admin/users/'+user.id,{method:'DELETE',body:JSON.stringify({reason})});setNotice(result.message);await loadUsers();}
    catch(err){setError(err.message||'The account could not be permanently deleted.');}finally{setBusy('');}
  }
  return <section className="workspace-panel" id="user-management" style={{gridColumn:'1 / -1'}}>
    <div className="workspace-panel-heading"><div><span className="workspace-kicker">IDENTITY & ACCESS CONTROL</span><h2>Registered users and sign-in activity</h2></div><button className="workspace-refresh" type="button" onClick={loadUsers} disabled={loading}><RefreshCw size={15}/> {loading?'Loading…':'Refresh users'}</button></div>
    <p className="workspace-empty">Includes customer, creator and administrator accounts. “Online recently” means a valid Neon Auth session was refreshed within five minutes; it does not guarantee the browser tab is currently open. Up to 200 accounts are shown.</p>
    <div style={{display:'flex',flexWrap:'wrap',gap:10,margin:'16px 0'}}>
      <label style={{flex:'1 1 240px',display:'flex',alignItems:'center',gap:8}}><Search size={17}/><input aria-label="Search users" value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')loadUsers();}} placeholder="Search name or email" style={{width:'100%'}}/></label>
      <select aria-label="Filter account status" value={filter} onChange={e=>setFilter(e.target.value)} style={{minWidth:150}}><option value="all">All account statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="closed">Closed / deleted</option><option value="unlinked">Neon Auth only</option></select>
      <button className="button button-secondary" type="button" onClick={loadUsers} disabled={loading}>Search</button>
    </div>
    {error&&<p role="alert" className="workspace-empty" style={{color:'#b42318'}}>{error}</p>}
    {notice&&<p role="status" className="workspace-empty">{notice}</p>}
    {loading?<p className="workspace-empty">Loading accounts and Neon Auth sessions…</p>:users.length===0?<p className="workspace-empty">No matching accounts were found.</p>:
      <div className="workspace-table-wrap"><table className="workspace-finance-table">
        <thead><tr><th>User</th><th>Access roles</th><th>Status</th><th>Sign-in activity</th><th>Joined</th><th>Administration</th></tr></thead>
        <tbody>{users.map(user=>{
          const protectedAccount=(user.roles||[]).some(role=>['super_admin','platform_admin','content_moderator','customer_support','finance_admin','analytics_viewer'].includes(role));
          return <tr key={user.id}>
            <td><strong>{user.display_name||'Unnamed user'}</strong><small style={{display:'block'}}>{user.email}</small></td>
            <td>{(user.roles||[]).length?user.roles.map(label).join(', '):'Customer / no role'}</td>
            <td>{label(user.account_status)}</td>
            <td><strong>{user.recently_active?'Online recently':'Not recently active'}</strong><small style={{display:'block'}}>{Number(user.active_sessions||0)} valid session(s)</small><small style={{display:'block'}}>Last activity: {formatDate(user.last_seen)}</small></td>
            <td>{formatDate(user.created_at)}</td>
            <td style={{minWidth:220}}>
              {canManage&&user.id&&!protectedAccount&&user.account_status!=='closed'?<>
                <textarea rows="2" maxLength="2000" aria-label={'Administrative reason for '+user.email} placeholder="Reason (required for suspend/delete)" value={reasons[user.id]||''} onChange={e=>setReasons(v=>({...v,[user.id]:e.target.value}))} style={{width:'100%',marginBottom:8}}/>
                <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
                  {user.account_status==='active'?<button className="button button-secondary" type="button" disabled={Boolean(busy)} onClick={()=>suspend(user)}><UserX size={15}/>{busy===user.id?'Working…':'Suspend'}</button>:<button className="button button-primary" type="button" disabled={Boolean(busy)} onClick={()=>restore(user)}><UserCheck size={15}/>{busy===user.id?'Working…':'Restore'}</button>}
                  <button className="button button-secondary" type="button" disabled={Boolean(busy)} onClick={()=>permanentlyDelete(user)}><Trash2 size={15}/>Delete permanently</button>
                </div>
              </>:<span className="workspace-empty">{protectedAccount?<><ShieldCheck size={14}/> Protected administrator account</>:'No actions available'}</span>}
            </td>
          </tr>;
        })}</tbody>
      </table></div>}
  </section>;
}
