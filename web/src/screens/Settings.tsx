import { useState } from 'react';
import { api } from '../api';
import { useApp } from '../ctx';
import { Icon } from '../components/Icon';
import { useLoad } from '../util';

export function Settings({ open, onClose, onAccounts }: { open: boolean; onClose: () => void; onAccounts: () => void }) {
  const { accounts, toast, toggleTheme } = useApp();
  const snips = useLoad(() => (open ? api.snippets() : Promise.resolve([])), [open]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  async function addSnip(e: React.FormEvent) {
    e.preventDefault();
    try { await api.addSnippet(title, body); setTitle(''); setBody(''); snips.reload(); toast('Texto salvo'); }
    catch (err) { toast((err as Error).message, true); }
  }
  async function disconnect(id: string) {
    await api.removeAccount(id); onAccounts(); toast('Conta desconectada');
  }
  async function logout() {
    await api.logout(); location.reload();
  }

  const igs = accounts.filter((a) => a.network === 'instagram');
  const xs = accounts.filter((a) => a.network === 'x');
  const ths = accounts.filter((a) => a.network === 'threads');

  return (
    <>
      <div className={`scrim ${open ? 'on' : ''}`} onClick={onClose} />
      <div className={`sheet settings ${open ? 'on' : ''}`} role="dialog" aria-label="Ajustes" aria-hidden={!open}>
        <div className="grab" />
        <h2>Ajustes</h2>

        <div className="sec" style={{ marginTop: 6 }}><h2>Contas</h2></div>
        <div className="list">
          {igs.map((a) => (
            <div className="row" key={a.id}>
              <div className="avatar" style={{ width: 38, height: 38 }}>{a.avatar ? <img src={a.avatar} alt="" /> : <Icon name="ig" />}</div>
              <div className="t"><b>Instagram</b><small>@{a.username}{a.name ? ` · ${a.name}` : ''}</small></div>
              <button className="btn danger" style={{ padding: '8px 12px' }} onClick={() => confirm(`Desconectar @${a.username}?`) && disconnect(a.id)}>Sair</button>
            </div>
          ))}
          <div className="row">
            <div className="avatar" style={{ width: 38, height: 38 }}><Icon name="ig" /></div>
            <div className="t"><b>{igs.length ? 'Adicionar / atualizar Instagram' : 'Instagram'}</b><small>Traz todas as contas Profissionais ligadas às suas Páginas</small></div>
            <a className="btn" href="/auth/meta/start" style={{ padding: '8px 14px' }}>{igs.length ? 'Sincronizar' : 'Conectar'}</a>
          </div>
          {ths.map((a) => (
            <div className="row" key={a.id}>
              <div className="avatar" style={{ width: 38, height: 38 }}>{a.avatar ? <img src={a.avatar} alt="" /> : <Icon name="at" />}</div>
              <div className="t"><b>Threads</b><small>@{a.username}</small></div>
              <button className="btn danger" style={{ padding: '8px 12px' }} onClick={() => confirm(`Desconectar @${a.username} do Threads?`) && disconnect(a.id)}>Sair</button>
            </div>
          ))}
          <div className="row">
            <div className="avatar" style={{ width: 38, height: 38 }}><Icon name="at" /></div>
            <div className="t"><b>{ths.length ? 'Adicionar Threads' : 'Threads'}</b><small>Uma conta por vez: entre no Threads com o perfil desejado antes</small></div>
            <a className="btn" href="/auth/threads/start" style={{ padding: '8px 14px' }}>Conectar</a>
          </div>
          {xs.map((a) => (
            <div className="row" key={a.id}>
              <div className="avatar" style={{ width: 38, height: 38 }}>{a.avatar ? <img src={a.avatar} alt="" /> : <Icon name="x" />}</div>
              <div className="t"><b>X</b><small>@{a.username}</small></div>
              <button className="btn danger" style={{ padding: '8px 12px' }} onClick={() => confirm(`Desconectar @${a.username} do X?`) && disconnect(a.id)}>Sair</button>
            </div>
          ))}
          <div className="row">
            <div className="avatar" style={{ width: 38, height: 38 }}><Icon name="x" /></div>
            <div className="t"><b>{xs.length ? 'Adicionar / reconectar X' : 'X'}</b><small>Uma conta por vez: entre no x.com com o perfil desejado antes</small></div>
            <a className="btn" href="/auth/x/start" style={{ padding: '8px 14px' }}>Conectar</a>
          </div>
        </div>

        <div className="sec"><h2>Textos salvos</h2><span className="muted" style={{ fontSize: 12 }}>hashtags, assinaturas, CTAs</span></div>
        <div className="list">
          {snips.data?.map((s) => (
            <div className="row" key={s.id}>
              <div className="t"><b>{s.title}</b><small>{s.body.slice(0, 80)}</small></div>
              <button className="iconbtn" aria-label="Apagar" onClick={async () => { await api.removeSnippet(s.id); snips.reload(); }}><Icon name="trash" /></button>
            </div>
          ))}
        </div>
        <form className="form2" onSubmit={addSnip}>
          <input id="snip-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título (ex.: Hashtags de setup)" />
          <textarea id="snip-body" value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="#setup #homestudio #criadordeconteudo" />
          <button className="btn ghost" type="submit"><Icon name="plus" />Salvar texto</button>
        </form>

        <div className="cta" style={{ marginTop: 24 }}>
          <button className="ghost" onClick={toggleTheme}>Tema claro/escuro</button>
          <button className="ghost" onClick={logout}>Sair do Pulso</button>
        </div>
      </div>
    </>
  );
}
