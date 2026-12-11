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
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [renameError, setRenameError] = useState('')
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
    }).catch(() => {
      if (!active) return
      setAuthError('网络连接失败，请刷新页面重试。')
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
    const { data, error } = await supabase.functions.invoke('username-auth', {
      body: { action: 'login', username: username.trim(), password },
    })
    if (error || !data?.session) {
      setAuthError(data?.error ?? '用户名或密码不正确，请检查后重试。')
    } else {
      const { error: sessionError } = await supabase.auth.setSession(data.session)
      if (sessionError) setAuthError('登录会话创建失败，请重试。')
    }
    setBusy(false)
  }
  const activateAccount = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    setBusy(true); setAuthError('')
    const { error } = await supabase.auth.signInWithPassword({ email: activationEmail.trim(), password })
    if (error) {
      setAuthError(error.message.toLowerCase().includes('email not confirmed')
        ? '邮箱尚未验证，请先打开验证邮件并点击确认链接。'
        : '邮箱或密码不正确，请检查后重试。')
    }
    setBusy(false)
  }
  const claimUsername = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !user) return
    setBusy(true); setAuthError('')
    const { data, error } = await supabase.functions.invoke('username-auth', {
      body: { action: 'claim', username: username.trim() },
    })
    if (error || !data?.username) {
      setAuthError(data?.error ?? '设置用户名失败，请换一个昵称或稍后重试。')
    } else {
      setCurrentUsername(data.username)
      setMemberMap(previous => ({ ...previous, [user.id]: data.username }))
    }
    setBusy(false)
  }
  const renameUsername = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !user || !renameValue.trim()) return
    setBusy(true); setRenameError('')
    const { data, error } = await supabase.functions.invoke('username-auth', {
      body: { action: 'rename', username: renameValue.trim() },
    })
    if (error || !data?.username) {
      setRenameError(data?.error ?? '修改失败，请稍后重试。')
    } else {
      setCurrentUsername(data.username)
      setMemberMap(previous => ({ ...previous, [user.id]: data.username }))
      setRenameOpen(false)
      setRenameValue('')
      setRenameError('')
    }
    setBusy(false)
  }

  const signOut = async () => {
    await supabase?.auth.signOut()
    setCurrentUsername(null); setMemo(null); setMessages([]); setTasks([])
    setUsername(''); setPassword(''); setAuthError(''); setAuthMode('login')
  }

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
  if (session && profileLoading) return <div className="loading">正在确认你的空间身份…</div>
  if (session && !currentUsername) return <div className="auth-shell"><div className="auth-card"><div className="brand-mark">♡</div><p className="eyebrow">ONE LAST STEP</p><h1>设置你的昵称</h1><p className="muted">这个昵称也是你以后登录时使用的用户名，会显示在留言和共同事项中。</p><form onSubmit={claimUsername}><label>你的昵称<input type="text" value={username} onChange={e => setUsername(e.target.value)} minLength={2} maxLength={24} autoComplete="nickname" placeholder="设置一个独一无二的昵称" required /></label>{authError && <p className="error">{authError}</p>}<button className="primary full" disabled={busy || username.trim().length < 2}>{busy ? '正在保存…' : '确认并进入空间'}</button></form><p className="footnote">2–24 个字符，不可包含空格。设置后将作为登录用户名。</p></div></div>
  if (!session) return <div className="auth-shell"><div className="auth-card"><div className="brand-mark">♡</div><p className="eyebrow">A LITTLE PLACE FOR TWO</p><h1>我们的空间</h1><p className="muted">只属于两个人的共享角落。</p>{authMode === 'login' ? <form onSubmit={signIn}><label>用户名<input type="text" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" placeholder="输入你的昵称" required /></label><label>密码<input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required /></label>{authError && <p className="error">{authError}</p>}<button className="primary full" disabled={busy || !username.trim() || !password}>{busy ? '正在登录…' : '进入我们的空间'}</button><button type="button" className="auth-switch" onClick={() => { setAuthMode('activate'); setAuthError(''); setPassword('') }}>首次使用？先用邮箱和密码激活账号</button></form> : <form onSubmit={activateAccount}><label>注册时使用的邮箱<input type="email" value={activationEmail} onChange={e => setActivationEmail(e.target.value)} autoComplete="email" required /></label><label>原账号密码<input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required /></label>{authError && <p className="error">{authError}</p>}<button className="primary full" disabled={busy || !activationEmail.trim() || !password}>{busy ? '正在验证…' : '验证并继续设置昵称'}</button><button type="button" className="auth-switch" onClick={() => { setAuthMode('login'); setAuthError(''); setPassword('') }}>返回用户名登录</button></form>}<p className="footnote">首次激活仅需一次邮箱和原密码；设置昵称后，以后只需用户名和密码登录。</p></div></div>

  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark small">♡</span><span><b>Our Space</b><small>我们的小小空间</small></span></a><div className="top-right"><span className="online-dot" /> <span className="online-label">空间成员 · {onlineNames.length} 位</span><span className="user-label">{currentUsername ?? '空间成员'}</span><button className="ghost rename-trigger" onClick={() => { setRenameValue(currentUsername ?? ''); setRenameError(''); setRenameOpen(true) }}>修改昵称</button><button className="ghost" onClick={signOut}>退出</button></div></header>
    {renameOpen && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setRenameOpen(false) }}><section className="rename-modal" role="dialog" aria-modal="true" aria-labelledby="rename-title"><button className="modal-close" type="button" onClick={() => setRenameOpen(false)} aria-label="关闭">×</button><p className="eyebrow">YOUR PROFILE</p><h2 id="rename-title">修改昵称</h2><p className="muted">修改后，登录用户名以及留言、成员列表中的显示名称都会同步更新。</p><form onSubmit={renameUsername}><label>新的昵称<input autoFocus type="text" value={renameValue} onChange={e => setRenameValue(e.target.value)} minLength={2} maxLength={24} placeholder="输入新的昵称" required /></label>{renameError && <p className="error">{renameError}</p>}<div className="modal-actions"><button type="button" className="secondary" onClick={() => setRenameOpen(false)}>取消</button><button className="primary" disabled={busy || renameValue.trim().length < 2}>{busy ? '正在保存…' : '保存昵称'}</button></div></form><p className="footnote">2–24 个字符，不可包含空格；昵称必须唯一。</p></section></div>}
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
