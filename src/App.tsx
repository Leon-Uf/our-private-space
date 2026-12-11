import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { createClient, type Session, type User } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null

type Member = { user_id: string; display_name: string }
type Memo = { id: string; title: string; content: unknown; updated_at: string; updated_by: string | null }
type Message = { id: string; parent_id: string | null; author_id: string; body: string; created_at: string; updated_at: string }
type Task = { id: string; title: string; details: string | null; due_at: string | null; is_completed: boolean; created_by: string | null; created_at: string }
type Tab = 'memo' | 'messages' | 'tasks'

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [authMode, setAuthMode] = useState<'login' | 'activate'>('login')
  const [username, setUsername] = useState('')
  const [activationEmail, setActivationEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [currentUsername, setCurrentUsername] = useState<string | null>(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [tab, setTab] = useState<Tab>('memo')
  const [memberMap, setMemberMap] = useState<Record<string, string>>({})
  const [memo, setMemo] = useState<Memo | null>(null)
  const [memoTitle, setMemoTitle] = useState('我们的备忘录')
  const [memoText, setMemoText] = useState('')
  const [memoState, setMemoState] = useState('正在连接…')
  const [messages, setMessages] = useState<Message[]>([])
  const [messageText, setMessageText] = useState('')
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDue, setTaskDue] = useState('')
  const [busy, setBusy] = useState(false)
  const user = session?.user ?? null

  useEffect(() => {
    if (!supabase) { setLoading(false); return }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false) })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => listener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !session) { setCurrentUsername(null); return }
    let active = true
    setCurrentUsername(null)
    setProfileLoading(true)
    supabase.functions.invoke('username-auth', { body: { action: 'profile' } }).then(({ data, error }) => {
      if (!active) return
      if (error) setAuthError('暂时无法读取账号资料，请刷新页面重试。')
      else setCurrentUsername(data?.username ?? null)
      setProfileLoading(false)
    })
    return () => { active = false }
  }, [session?.access_token])

  const loadAll = useCallback(async (currentUser: User) => {
    if (!supabase) return
    const [members, memos, msgs, taskRows] = await Promise.all([
      supabase.from('workspace_members').select('user_id,display_name'),
      supabase.from('shared_memos').select('*').order('updated_at', { ascending: false }).limit(1),
      supabase.from('messages').select('*').is('deleted_at', null).order('created_at', { ascending: true }),
      supabase.from('tasks').select('*').order('is_completed', { ascending: true }).order('created_at', { ascending: false }),
    ])
    if (members.error) console.error(members.error)
    const names: Record<string, string> = {}
    ;(members.data ?? []).forEach((m: Member) => { names[m.user_id] = m.display_name })
    setMemberMap(names)
    if (memos.error) console.error(memos.error)
    let currentMemo = (memos.data?.[0] as Memo | undefined) ?? null
    if (!currentMemo) {
      const created = await supabase.from('shared_memos').insert({ title: '我们的备忘录', content: { text: '' }, created_by: currentUser.id }).select('*').single()
      if (created.error) console.error(created.error)
      else currentMemo = created.data as Memo
    }
    if (currentMemo) {
      setMemo(currentMemo); setMemoTitle(currentMemo.title)
      const content = currentMemo.content as { text?: string } | null
      setMemoText(content?.text ?? '')
      setMemoState('已同步')
    }
    if (msgs.error) console.error(msgs.error); else setMessages((msgs.data ?? []) as Message[])
    if (taskRows.error) console.error(taskRows.error); else setTasks((taskRows.data ?? []) as Task[])
  }, [])

  useEffect(() => {
    if (user && currentUsername) void loadAll(user)
  }, [user, currentUsername, loadAll])

  useEffect(() => {
    if (!supabase || !user || !currentUsername) return
    const channel = supabase.channel('our-space-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_memos' }, () => { void loadAll(user) })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => { void loadAll(user) })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => { void loadAll(user) })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [user, currentUsername, loadAll])

  useEffect(() => {
    if (!supabase || !user || !currentUsername || !memo) return
    const timer = window.setTimeout(async () => {
      setMemoState('保存中…')
      const { error } = await supabase.from('shared_memos').update({
        title: memoTitle.trim() || '我们的备忘录',
        content: { text: memoText },
        updated_by: user.id,
      }).eq('id', memo.id)
      setMemoState(error ? '保存失败，请重试' : '已保存')
      if (error) console.error(error)
    }, 700)
    return () => window.clearTimeout(timer)
  }, [memoTitle, memoText, memo?.id, user, currentUsername])

  const signIn = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    setBusy(true); setAuthError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setAuthError(error.message)
    setBusy(false)
  }
  const signOut = async () => { await supabase?.auth.signOut(); setMemo(null); setMessages([]); setTasks([]) }

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !user || !messageText.trim()) return
    setBusy(true)
    const { error } = await supabase.from('messages').insert({ body: messageText.trim(), author_id: user.id, parent_id: replyTo?.id ?? null })
    if (error) alert('发送失败：' + error.message)
    else { setMessageText(''); setReplyTo(null); void loadAll(user) }
    setBusy(false)
  }
  const deleteMessage = async (id: string) => {
    if (!supabase || !user || !confirm('确定删除这条留言？')) return
    const { error } = await supabase.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', id).eq('author_id', user.id)
    if (error) alert('删除失败：' + error.message); else void loadAll(user)
  }
  const addTask = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !user || !taskTitle.trim()) return
    const { error } = await supabase.from('tasks').insert({ title: taskTitle.trim(), due_at: taskDue ? new Date(taskDue).toISOString() : null, created_by: user.id })
    if (error) alert('添加失败：' + error.message)
    else { setTaskTitle(''); setTaskDue(''); void loadAll(user) }
  }
  const toggleTask = async (task: Task) => {
    if (!supabase) return
    const { error } = await supabase.from('tasks').update({ is_completed: !task.is_completed, updated_by: user?.id }).eq('id', task.id)
    if (error) alert('更新失败：' + error.message); else if (user) void loadAll(user)
  }
  const removeTask = async (id: string) => {
    if (!supabase || !confirm('确定删除这个事项？')) return
    const { error } = await supabase.from('tasks').delete().eq('id', id)
    if (error) alert('删除失败：' + error.message); else if (user) void loadAll(user)
  }

  const onlineNames = useMemo(() => Object.values(memberMap), [memberMap])
  if (!supabase) return <div className="setup"><div className="setup-card"><div className="brand-mark">♡</div><h1>Our Space</h1><p>还差最后一步：配置网站连接信息。</p><code>VITE_SUPABASE_URL</code><code>VITE_SUPABASE_PUBLISHABLE_KEY</code><p>请在 Cloudflare Pages 的环境变量中填写 Supabase 项目 URL 和 Publishable key，然后重新部署。</p></div></div>
  if (loading) return <div className="loading">正在打开我们的空间…</div>
  if (!session) return <div className="auth-shell"><div className="auth-card"><div className="brand-mark">♡</div><p className="eyebrow">A LITTLE PLACE FOR TWO</p><h1>我们的空间</h1><p className="muted">只属于两个人的共享角落。</p><form onSubmit={signIn}><label>邮箱地址<input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" required /></label><label>密码<input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required /></label>{authError && <p className="error">{authError}</p>}<button className="primary full" disabled={busy}>{busy ? '正在登录…' : '进入我们的空间'}</button></form><p className="footnote">此空间仅限受邀账号访问，不开放公开注册。</p></div></div>

  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark small">♡</span><span><b>Our Space</b><small>我们的小小空间</small></span></a><div className="top-right"><span className="online-dot" /> <span className="online-label">空间成员 · {onlineNames.length} 位</span><span className="user-label">{memberMap[user?.id ?? ''] ?? user?.email}</span><button className="ghost" onClick={signOut}>退出</button></div></header>
    <div className="layout"><aside className="sidebar"><p className="side-heading">SHARED SPACE</p><button className={tab==='memo'?'nav-item active':'nav-item'} onClick={()=>setTab('memo')}><span>✎</span> 共享备忘录</button><button className={tab==='messages'?'nav-item active':'nav-item'} onClick={()=>setTab('messages')}><span>♡</span> 私人留言板 <i>{messages.length}</i></button><button className={tab==='tasks'?'nav-item active':'nav-item'} onClick={()=>setTab('tasks')}><span>☑</span> 共同事项 <i>{tasks.filter(t=>!t.is_completed).length}</i></button><div className="sidebar-note"><span>✧</span><p>把想说的话、想做的事，都留在这里。</p></div><div className="member-box"><p className="side-heading">SPACE MEMBERS</p>{Object.entries(memberMap).map(([id,name])=><div className="member" key={id}><span className="avatar">{name.slice(0,1)}</span>{name}{id===user?.id?'（你）':''}</div>)}</div></aside>
    <main className="main">
      {tab==='memo' && <section className="panel memo-panel"><div className="section-top"><div><p className="eyebrow">OUR SHARED NOTE</p><h1>共享备忘录</h1><p className="muted">想到什么就写下来，内容会自动保存并同步。</p></div><span className="save-status">{memoState}</span></div><input className="memo-title" value={memoTitle} onChange={e=>setMemoTitle(e.target.value)} placeholder="给这份备忘录起个标题" /><textarea className="memo-editor" value={memoText} onChange={e=>setMemoText(e.target.value)} placeholder="在这里写下你们想共同记录的内容……" /><div className="memo-meta">最后修改：{memo?.updated_at ? new Date(memo.updated_at).toLocaleString() : '—'}{memo?.updated_by ? ' · '+(memberMap[memo.updated_by] ?? '成员') : ''}</div></section>}
      {tab==='messages' && <section className="panel"><div className="section-top"><div><p className="eyebrow">A NOTE FOR YOU</p><h1>私人留言板</h1><p className="muted">给对方留句话，新的留言会自动出现。</p></div><span className="count-pill">{messages.length} 条留言</span></div><div className="message-list">{messages.map(m=><article className={m.author_id===user?.id?'message mine':'message'} key={m.id}><div className="message-head"><b>{memberMap[m.author_id] ?? '成员'}</b><time>{new Date(m.created_at).toLocaleString()}</time></div><p>{m.body}</p><div className="message-actions"><button onClick={()=>setReplyTo(m)}>回复</button>{m.author_id===user?.id && <button onClick={()=>deleteMessage(m.id)}>删除</button>}</div>{m.parent_id && <small className="reply-tag">回复了一条留言</small>}</article>)}</div><form className="composer" onSubmit={sendMessage}>{replyTo && <div className="replying">回复 {memberMap[replyTo.author_id] ?? '成员'}：{replyTo.body.slice(0,70)}<button type="button" onClick={()=>setReplyTo(null)}>取消</button></div>}<textarea value={messageText} onChange={e=>setMessageText(e.target.value)} placeholder="写一条留言……" rows={3} /><div className="composer-bottom"><span>只有空间成员可以查看</span><button className="primary" disabled={busy || !messageText.trim()}>发送留言 ↗</button></div></form></section>}
      {tab==='tasks' && <section className="panel"><div className="section-top"><div><p className="eyebrow">THINGS TO DO TOGETHER</p><h1>共同事项</h1><p className="muted">把计划变成一件件可以完成的小事。</p></div><span className="count-pill">{tasks.filter(t=>!t.is_completed).length} 项待完成</span></div><form className="task-form" onSubmit={addTask}><input value={taskTitle} onChange={e=>setTaskTitle(e.target.value)} placeholder="添加一件想一起做的事…" /><input type="datetime-local" value={taskDue} onChange={e=>setTaskDue(e.target.value)} aria-label="截止时间" /><button className="primary" disabled={!taskTitle.trim()}>添加</button></form><div className="task-list">{tasks.map(t=><div className={t.is_completed?'task done':'task'} key={t.id}><button className="check" onClick={()=>toggleTask(t)} aria-label="切换完成状态">{t.is_completed?'✓':''}</button><div className="task-copy"><b>{t.title}</b>{t.due_at && <small>截止：{new Date(t.due_at).toLocaleString()}</small>}</div><span className="task-author">{memberMap[t.created_by ?? ''] ?? ''}</span><button className="delete-task" onClick={()=>removeTask(t.id)}>×</button></div>)}</div></section>}
      <footer className="footer">Made for two, kept in sync <span>✧</span></footer>
    </main></div>
  </div>
}
export default App
