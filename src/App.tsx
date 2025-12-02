import React, { useState, useEffect, useRef } from 'react';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, setDoc, getDoc 
} from 'firebase/firestore';
import { 
  getAuth, signInAnonymously 
} from 'firebase/auth';
import { 
  Users, DollarSign, TrendingUp, Plus, Trash2, Save, PieChart, Calendar as CalendarIcon, 
  Sparkles, Wallet, Loader2, AlertCircle, Edit3, LogOut, UserCheck, Shield, 
  Lock, CheckCircle, Clock, ShoppingBag, Settings, Key, UserX, 
  RefreshCw, MessageSquare, Send, Bot, Download, Filter, BarChart3, Trophy, Target, Percent, ListPlus, X, Check
} from 'lucide-react';

// --- CONFIGURAÇÃO DO FIREBASE ---
const firebaseConfig = {
  apiKey: "AIzaSyBtqLxw6Q1C3jl4OQUQWs0gFL4zBlchylA",
  authDomain: "dash-academy-abc1a.firebaseapp.com",
  projectId: "dash-academy-abc1a",
  storageBucket: "dash-academy-abc1a.firebasestorage.app",
  messagingSenderId: "191725431808",
  appId: "1:191725431808:web:9b21156131278285b33ce5"
};

let app, db, auth;
try {
  app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
  db = getFirestore(app);
  auth = getAuth(app);
} catch (error) {
  console.error("Erro Firebase:", error);
}

// --- TIPOS ---
interface CommissionTier { limit: number; rate: number; }

interface Manager { 
  id: string; 
  name: string; 
  pin?: string; 
  useCustomTiers?: boolean;
  customTiers?: CommissionTier[]; 
}

interface Record { 
  id: string; managerId: string; profit: number; rate: number; commission: number; 
  date: string; notes: string; shopifyStatus: 'pending'|'received'; paymentStatus: 'unpaid'|'paid'; 
}

interface ChatMessage { id: string; role: 'user'|'model'; text: string; }
interface SystemConfig { 
  adminPin: string; 
  monthlyGoal: number; 
  tiers: CommissionTier[]; 
}

// --- APP ---
export default function App() {
  const [managers, setManagers] = useState<Manager[]>([]);
  const [records, setRecords] = useState<Record[]>([]);
  
  // Configuração Global Padrão
  const [config, setConfig] = useState<SystemConfig>({ 
    adminPin: '1234', 
    monthlyGoal: 20000,
    tiers: [{ limit: 10000, rate: 10 }, { limit: 20000, rate: 15 }, { limit: 999999999, rate: 20 }]
  });
  
  const [user, setUser] = useState<string | null>(null);
  const [view, setView] = useState('dashboard');
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(false);

  // Helper Data
  const getLocalToday = () => {
    const d = new Date();
    return new Date(d.getTime() - (d.getTimezoneOffset() * 60000)).toISOString().split('T')[0];
  };

  // Filtros (Alterado para suportar data específica)
  const [dateFilter, setDateFilter] = useState<'all'|'month'|'specific'>('specific');
  const [filterSpecificDate, setFilterSpecificDate] = useState(getLocalToday()); // Data selecionada no filtro

  // Login
  const [loginStep, setLoginStep] = useState<'select'|'pin'>('select');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [inputPin, setInputPin] = useState('');

  // Edição de Gestor
  const [editingManager, setEditingManager] = useState<Manager | null>(null);

  // Forms Gerais
  const [newName, setNewName] = useState('');
  const [newPin, setNewPin] = useState('');
  
  const [formProfit, setFormProfit] = useState('');
  const [formManager, setFormManager] = useState('');
  const [formDate, setFormDate] = useState(getLocalToday());
  const [formRate, setFormRate] = useState<number | string>(0); 
  const [rateSource, setRateSource] = useState('');

  // Config Admin
  const [confAdminPin, setConfAdminPin] = useState('');
  const [confGoal, setConfGoal] = useState('');
  const [confTiers, setConfTiers] = useState<CommissionTier[]>([]);

  // IA
  const [apiKey, setApiKey] = useState(localStorage.getItem('gemini_key') || '');
  const [chatMsg, setChatMsg] = useState<ChatMessage[]>([{id:'1', role:'model', text:'Olá! Analiso os dados financeiros da equipa.'}]);
  const [chatInput, setChatInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // --- SYNC ---
  useEffect(() => {
    if (!auth) return;
    signInAnonymously(auth).catch((err) => {
      if (err.code.includes('configuration-not-found')) setAuthError(true);
    });

    const unsubMgr = onSnapshot(collection(db, 'managers'), snap => setManagers(snap.docs.map(d => ({ id: d.id, ...d.data() } as Manager))));
    const unsubRec = onSnapshot(collection(db, 'records'), snap => {
      setRecords(snap.docs.map(d => ({ id: d.id, ...d.data() } as Record)).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
      setLoading(false);
    });
    
    const unsubConf = onSnapshot(doc(db, 'settings', 'config'), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as SystemConfig;
        const finalConfig = { 
          ...data, 
          tiers: data.tiers || [{ limit: 10000, rate: 10 }, { limit: 20000, rate: 15 }, { limit: 999999999, rate: 20 }] 
        };
        setConfig(finalConfig);
        setConfGoal(finalConfig.monthlyGoal.toString());
        setConfAdminPin(finalConfig.adminPin);
        setConfTiers(finalConfig.tiers);
      } else {
        setDoc(doc(db, 'settings', 'config'), config);
      }
    });

    return () => { unsubMgr(); unsubRec(); unsubConf(); };
  }, []);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [chatMsg, view]);

  // --- CÁLCULO DE TAXA INTELIGENTE ---
  useEffect(() => {
    const val = parseFloat(formProfit);
    if (!val) { 
      if (!formManager) setFormRate(0); 
      setRateSource('');
      return; 
    }

    const selectedManager = managers.find(m => m.id === formManager);
    let tiersToUse = config.tiers;
    let sourceLabel = "Tabela Global";

    if (selectedManager?.useCustomTiers && selectedManager.customTiers && selectedManager.customTiers.length > 0) {
      tiersToUse = selectedManager.customTiers;
      sourceLabel = `Tabela de ${selectedManager.name}`;
    }

    const sortedTiers = [...tiersToUse].sort((a, b) => a.limit - b.limit);
    const matchingTier = sortedTiers.find(t => val <= t.limit);
    
    if (matchingTier) {
      setFormRate(matchingTier.rate);
      setRateSource(sourceLabel);
    } else {
      if (sortedTiers.length > 0) {
        setFormRate(sortedTiers[sortedTiers.length - 1].rate);
        setRateSource(sourceLabel);
      } else {
        setFormRate(0);
        setRateSource('Sem regras definidas');
      }
    }
  }, [formProfit, formManager, managers, config.tiers]);

  // --- LOGICA FILTRO (AGORA COM DATA ESPECÍFICA) ---
  const getFilteredRecords = () => {
    let filtered = user === 'admin' ? records : records.filter(r => r.managerId === user);
    const now = new Date();
    
    if (dateFilter === 'month') {
      filtered = filtered.filter(r => {
        const d = new Date(r.date);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      });
    } else if (dateFilter === 'specific') {
      // Filtra pela data exata escolhida no calendário
      filtered = filtered.filter(r => r.date.split('T')[0] === filterSpecificDate);
    }
    // 'all' retorna tudo, sem filtro adicional
    return filtered;
  };

  const visible = getFilteredRecords();

  const handleLoginAttempt = (id: string) => {
    setSelectedUserId(id);
    setLoginStep('pin');
    setInputPin('');
  };

  const verifyPin = () => {
    if (selectedUserId === 'admin') {
      if (inputPin === config.adminPin) { setUser('admin'); setLoginStep('select'); setView('dashboard'); }
      else { alert("Senha incorreta!"); }
    } else {
      const manager = managers.find(m => m.id === selectedUserId);
      if (!manager?.pin || manager.pin === inputPin) { setUser(selectedUserId); setLoginStep('select'); setView('dashboard'); }
      else { alert("PIN Incorreto!"); }
    }
  };

  // --- FUNÇÕES DE CRUD E TIERS ---
  const handleUpdateTier = (tiers: CommissionTier[], setTiers: (t: CommissionTier[]) => void, idx: number, field: 'limit'|'rate', val: string) => {
    const newTiers = [...tiers];
    newTiers[idx] = { ...newTiers[idx], [field]: parseFloat(val) || 0 };
    setTiers(newTiers);
  };
  const handleRemoveTier = (tiers: CommissionTier[], setTiers: (t: CommissionTier[]) => void, idx: number) => {
    const newTiers = [...tiers];
    newTiers.splice(idx, 1);
    setTiers(newTiers);
  };

  const saveManager = async () => {
    if (editingManager) {
      await updateDoc(doc(db, 'managers', editingManager.id), {
        name: editingManager.name,
        pin: editingManager.pin,
        useCustomTiers: editingManager.useCustomTiers || false,
        customTiers: editingManager.customTiers || []
      });
      setEditingManager(null);
    } else {
      if (!newName.trim()) return;
      await addDoc(collection(db, 'managers'), { name: newName, pin: newPin, useCustomTiers: false, customTiers: [] });
      setNewName(''); setNewPin('');
    }
  };

  const saveConfig = async () => {
    if (!confAdminPin || !confGoal) return;
    await setDoc(doc(db, 'settings', 'config'), { 
      adminPin: confAdminPin, 
      monthlyGoal: parseFloat(confGoal),
      tiers: confTiers
    });
    alert("Configurações atualizadas!");
  };

  const saveRecord = async () => {
    const mid = user === 'admin' ? formManager : user;
    if (!mid || !formProfit) return;
    
    const finalRate = parseFloat(formRate.toString()) || 0;

    await addDoc(collection(db, 'records'), {
      managerId: mid,
      profit: parseFloat(formProfit),
      rate: finalRate,
      commission: parseFloat(formProfit) * (finalRate / 100),
      date: new Date(formDate).toISOString(),
      notes: 'Lucro Diário',
      shopifyStatus: 'pending',
      paymentStatus: 'unpaid'
    });
    setFormProfit(''); setFormDate(getLocalToday()); if (user === 'admin') setFormManager(''); setView('dashboard');
  };

  const toggleStatus = async (id: string, field: 'shopifyStatus' | 'paymentStatus', current: string) => {
    const next = current === 'pending' ? 'received' : current === 'received' ? 'pending' : current === 'unpaid' ? 'paid' : 'unpaid';
    await updateDoc(doc(db, 'records', id), { [field]: next });
  };

  const deleteRecord = async (id: string) => { if (confirm('Apagar permanentemente?')) await deleteDoc(doc(db, 'records', id)); };
  const deleteManager = async (id: string) => { if (confirm('Remover gestor?')) await deleteDoc(doc(db, 'managers', id)); };

  const exportCSV = () => {
    const headers = "Data,Gestor,Lucro,Taxa,Comissao,StatusShopify,Pagamento\n";
    const rows = visible.map(r => {
      const mgrName = managers.find(m => m.id === r.managerId)?.name || 'N/A';
      return `${r.date.split('T')[0]},${mgrName},${r.profit},${r.rate}%,${r.commission},${r.shopifyStatus},${r.paymentStatus}`;
    }).join("\n");
    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `comissoes_${new Date().toISOString().split('T')[0]}.csv`; a.click();
  };

  const format = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

  // --- RANKING ---
  const getRankingData = () => {
    const now = new Date();
    const monthRecords = records.filter(r => {
      const d = new Date(r.date);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
    const ranking = managers.map(m => {
      const total = monthRecords.filter(r => r.managerId === m.id).reduce((a, b) => a + b.profit, 0);
      return { name: m.name, total };
    });
    ranking.sort((a, b) => b.total - a.total);
    const maxVal = ranking.length > 0 ? ranking[0].total : 1;
    return ranking.map(r => ({ ...r, percent: maxVal > 0 ? (r.total / maxVal) * 100 : 0 }));
  };

  // --- IA ---
  const sendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !apiKey) { if(!apiKey) setView('settings'); return; }
    const text = chatInput; setChatInput(''); setChatMsg(p=>[...p,{id:Date.now().toString(),role:'user',text}]); setAiLoading(true);
    try {
      const context = { total_lucro: visible.reduce((a,b)=>a+b.profit,0), pendente: visible.filter(r=>r.paymentStatus==='unpaid').reduce((a,b)=>a+b.commission,0) };
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ contents: [{ parts: [{ text: `Analista financeiro. Dados: ${JSON.stringify(context)}. Pergunta: "${text}".` }] }] })
      });
      const data = await res.json();
      setChatMsg(p=>[...p,{id:Date.now().toString(),role:'model',text: data.candidates?.[0]?.content?.parts?.[0]?.text || "Erro."}]);
    } catch (e) { setChatMsg(p=>[...p,{id:Date.now().toString(),role:'model',text:"Erro conexão."}]); }
    setAiLoading(false);
  };

  const ProgressBar = ({ value, max, label }: { value: number, max: number, label: string }) => {
    const pct = Math.min(100, Math.max(0, (value / max) * 100));
    return (
      <div className="mb-4">
        <div className="flex justify-between text-xs font-bold text-slate-500 mb-1"><span>{label}</span><span>{Math.round(pct)}%</span></div>
        <div className="h-2 bg-slate-200 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-blue-500 to-purple-600 transition-all duration-500" style={{ width: `${pct}%` }}></div></div>
      </div>
    );
  };

  if (authError) return <div className="p-10 text-center"><h1 className="text-red-600 font-bold">Erro Auth</h1><button onClick={()=>window.location.reload()} className="underline">Recarregar</button></div>;
  if (loading) return <div className="h-screen flex items-center justify-center"><Loader2 className="animate-spin text-blue-600"/></div>;

  if (!user) return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-2xl shadow-xl w-full max-w-md">
        <div className="text-center mb-8">
          <div className="bg-blue-600 w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 text-white shadow-lg"><TrendingUp size={32}/></div>
          <h1 className="text-2xl font-bold text-slate-800">Comissões Online</h1>
        </div>
        {loginStep === 'select' ? (
          <div className="space-y-2">
            <button onClick={() => handleLoginAttempt('admin')} className="w-full bg-slate-800 text-white p-4 rounded-xl flex items-center gap-3 mb-6 hover:bg-slate-700 font-bold justify-between group">
              <div className="flex items-center gap-3"><Shield/> Administrador</div><Lock size={16} className="text-slate-400 group-hover:text-white"/>
            </button>
            <p className="text-xs font-bold text-slate-400 uppercase">Gestores</p>
            {managers.map(m => (
              <button key={m.id} onClick={() => handleLoginAttempt(m.id)} className="w-full border p-3 rounded-lg flex items-center gap-3 hover:bg-slate-50 justify-between group">
                <div className="flex items-center gap-3"><UserCheck className="text-blue-500"/> {m.name}</div>
                {m.pin && <Lock size={14} className="text-slate-300 group-hover:text-blue-400"/>}
              </button>
            ))}
          </div>
        ) : (
          <div>
            <button onClick={() => setLoginStep('select')} className="text-xs text-blue-500 mb-4 font-bold">← Voltar</button>
            <h2 className="font-bold text-lg mb-2">{selectedUserId === 'admin' ? 'Senha Admin' : 'PIN de Acesso'}</h2>
            <input type="password" value={inputPin} onChange={e => setInputPin(e.target.value)} className="w-full text-center text-2xl tracking-widest border p-3 rounded-lg mb-4 focus:ring-2 focus:ring-blue-500 outline-none" placeholder="****" autoFocus/>
            <button onClick={verifyPin} className="w-full bg-blue-600 text-white p-3 rounded-lg font-bold">Entrar</button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-800">
      <header className="bg-slate-900 text-white p-4 sticky top-0 z-20 shadow-md">
        <div className="max-w-6xl mx-auto flex justify-between items-center">
          <div className="font-bold text-lg flex items-center gap-2"><TrendingUp className="text-blue-400"/> {user === 'admin' ? 'Admin' : 'Portal'}</div>
          <div className="flex gap-2">
            <button onClick={() => setView('dashboard')} className={`p-2 rounded hover:bg-white/10 ${view==='dashboard'?'bg-white/20':''}`}><PieChart size={20}/></button>
            <button onClick={() => setView('chat')} className={`p-2 rounded hover:bg-white/10 ${view==='chat'?'bg-white/20':''}`}><MessageSquare size={20}/></button>
            {user === 'admin' && <button onClick={() => setView('managers')} className={`p-2 rounded hover:bg-white/10 ${view==='managers'?'bg-white/20':''}`}><Users size={20}/></button>}
            <button onClick={() => setView('settings')} className={`p-2 rounded hover:bg-white/10 ${view==='settings'?'bg-white/20':''}`}><Settings size={20}/></button>
            <button onClick={() => setUser(null)} className="p-2 ml-2 hover:text-red-300"><LogOut size={20}/></button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 space-y-6">
        {view === 'dashboard' && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-100">
                <div className="text-xs font-bold text-slate-400 uppercase mb-1">
                  Lucro ({dateFilter === 'all' ? 'Total' : dateFilter === 'month' ? 'Este Mês' : 'Selecionado'})
                </div>
                <div className="text-3xl font-bold text-slate-800">{format(visible.reduce((a,b)=>a+b.profit,0))}</div>
              </div>
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-100">
                <div className="text-xs font-bold text-amber-500 uppercase mb-1">{user === 'admin' ? 'A Pagar' : 'A Receber'}</div>
                <div className="text-3xl font-bold text-amber-600">{format(visible.filter(r=>r.paymentStatus==='unpaid' && r.shopifyStatus==='received').reduce((a,b)=>a+b.commission,0))}</div>
              </div>
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-100">
                <div className="text-xs font-bold text-green-500 uppercase mb-1">Pago</div>
                <div className="text-3xl font-bold text-green-600">{format(visible.filter(r=>r.paymentStatus==='paid').reduce((a,b)=>a+b.commission,0))}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-100">
                <h3 className="font-bold text-lg mb-4 flex items-center gap-2"><Target size={20} className="text-red-500"/> Meta do Mês</h3>
                <ProgressBar value={visible.reduce((a,b)=>a+b.profit,0)} max={config.monthlyGoal} label={`Alvo: ${format(config.monthlyGoal)}`} />
                <div className="text-xs text-slate-400 mt-2 text-center">Faltam {format(Math.max(0, config.monthlyGoal - visible.reduce((a,b)=>a+b.profit,0)))}</div>
              </div>
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-100">
                <h3 className="font-bold text-lg mb-4 flex items-center gap-2"><Trophy size={20} className="text-yellow-500"/> Ranking (Mês)</h3>
                <div className="space-y-3">
                  {getRankingData().slice(0, 5).map((r, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${i===0?'bg-yellow-100 text-yellow-700':i===1?'bg-slate-100 text-slate-600':'bg-slate-50 text-slate-400'}`}>#{i+1}</div>
                      <div className="flex-1">
                        <div className="flex justify-between text-xs mb-1 font-medium"><span>{r.name}</span></div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-blue-500" style={{ width: `${r.percent}%` }}></div></div>
                      </div>
                    </div>
                  ))}
                  {getRankingData().length === 0 && <div className="text-slate-400 text-sm text-center">Sem dados.</div>}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 items-center justify-between">
              {/* NOVO FILTRO DE DATA */}
              <div className="flex bg-white rounded-lg p-1 border shadow-sm items-center gap-1">
                <button onClick={()=>setDateFilter('all')} className={`px-3 py-1 text-xs font-bold rounded ${dateFilter==='all'?'bg-slate-800 text-white':'text-slate-500 hover:bg-slate-50'}`}>Tudo</button>
                <button onClick={()=>setDateFilter('month')} className={`px-3 py-1 text-xs font-bold rounded ${dateFilter==='month'?'bg-slate-800 text-white':'text-slate-500 hover:bg-slate-50'}`}>Mês</button>
                
                {/* Seletor de Data Específica */}
                <div className={`flex items-center gap-1 px-2 py-1 rounded transition-colors ${dateFilter==='specific' ? 'bg-blue-50 border border-blue-200' : 'hover:bg-slate-50'}`}>
                  <CalendarIcon size={14} className={dateFilter==='specific'?'text-blue-600':'text-slate-400'} />
                  <input 
                    type="date" 
                    value={filterSpecificDate}
                    onChange={(e) => {
                      setFilterSpecificDate(e.target.value);
                      setDateFilter('specific');
                    }}
                    className={`text-xs font-bold bg-transparent outline-none w-24 ${dateFilter==='specific'?'text-blue-700':'text-slate-500'}`}
                  />
                </div>
              </div>

              <div className="flex gap-2">
                <button onClick={exportCSV} className="bg-white text-slate-600 border px-3 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-slate-50 shadow-sm"><Download size={16}/> CSV</button>
                <button onClick={() => setView('new')} className="bg-blue-600 text-white px-4 py-2 rounded-lg flex items-center gap-2 font-bold shadow hover:bg-blue-700 transition"><Plus size={18}/> Novo Lucro</button>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b text-slate-500 bg-slate-50/50">
                  <tr>
                    <th className="p-3">Data</th>
                    {user === 'admin' && <th className="p-3">Gestor</th>}
                    <th className="p-3 text-right">Lucro</th>
                    <th className="p-3 text-right">Comissão</th>
                    <th className="p-3 text-center">Shopify</th>
                    <th className="p-3 text-center">Pagamento</th>
                    {user === 'admin' && <th className="p-3 text-center">Apagar</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visible.map(r => (
                    <tr key={r.id} className="hover:bg-slate-50 transition">
                      <td className="p-3 text-slate-600">{new Date(r.date).toLocaleDateString()}</td>
                      {user === 'admin' && <td className="p-3 font-medium text-slate-800">{managers.find(m=>m.id===r.managerId)?.name}</td>}
                      <td className="p-3 text-right">{format(r.profit)}</td>
                      <td className="p-3 text-right font-bold text-green-600">{format(r.commission)}</td>
                      <td className="p-3 text-center">
                        <button disabled={user!=='admin'} onClick={()=>toggleStatus(r.id,'shopifyStatus',r.shopifyStatus)} className={`px-2 py-1 rounded text-[10px] uppercase font-bold tracking-wider w-24 ${r.shopifyStatus==='received'?'bg-indigo-100 text-indigo-700 border border-indigo-200':'bg-slate-100 text-slate-500 border border-slate-200'}`}>
                          {r.shopifyStatus==='received'?'Recebido':'Pendente'}
                        </button>
                      </td>
                      <td className="p-3 text-center">
                        <button disabled={user!=='admin'} onClick={()=>toggleStatus(r.id,'paymentStatus',r.paymentStatus)} className={`px-2 py-1 rounded text-[10px] uppercase font-bold tracking-wider w-24 ${r.paymentStatus==='paid'?'bg-green-100 text-green-700 border border-green-200':'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                          {r.paymentStatus==='paid'?'PAGO':'A Pagar'}
                        </button>
                      </td>
                      {user === 'admin' && (
                        <td className="p-3 text-center">
                          <button onClick={()=>deleteRecord(r.id)} className="text-red-400 hover:bg-red-50 p-2 rounded-full"><Trash2 size={16}/></button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {view === 'new' && (
          <div className="max-w-md mx-auto bg-white p-6 rounded-xl shadow-lg border border-slate-100">
            <h2 className="font-bold text-xl mb-6 flex gap-2 items-center text-slate-800"><DollarSign className="text-green-600"/> Lançar Novo Lucro</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Data</label>
                <input type="date" value={formDate} onChange={e=>setFormDate(e.target.value)} className="w-full border p-3 rounded-lg"/>
              </div>
              {user === 'admin' && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Gestor</label>
                  <select value={formManager} onChange={e=>setFormManager(e.target.value)} className="w-full border p-3 rounded-lg">
                    <option value="">Selecione...</option>
                    {managers.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Valor (R$)</label>
                <input type="number" placeholder="0.00" value={formProfit} onChange={e=>setFormProfit(e.target.value)} className="w-full border p-3 rounded-lg text-lg font-bold"/>
              </div>

              <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-sm font-bold text-slate-500 uppercase flex items-center gap-1"><Percent size={14}/> Taxa Aplicada</span>
                  <div className="flex items-center bg-white border rounded px-2 py-1">
                    <input type="number" value={formRate} onChange={e=>setFormRate(e.target.value)} className="w-12 text-right outline-none font-bold text-slate-800"/>
                    <span className="text-slate-500 ml-1">%</span>
                  </div>
                </div>
                <div className="flex justify-between text-lg font-bold border-t border-slate-200 pt-2 mt-2">
                  <span className="text-slate-700">Comissão:</span>
                  <span className="text-green-600">{format(parseFloat(formProfit||'0')*(parseFloat(formRate.toString())/100))}</span>
                </div>
                {parseFloat(formProfit) > 0 && (
                  <div className="mt-2 text-xs text-blue-600 bg-blue-50 p-2 rounded border border-blue-100 flex items-center gap-2">
                    <Sparkles size={12}/>
                    <span>{rateSource || 'Taxa calculada automaticamente.'}</span>
                  </div>
                )}
              </div>
            </div>
            <div className="flex gap-2 mt-6">
              <button onClick={()=>setView('dashboard')} className="flex-1 p-3 rounded-lg border">Cancelar</button>
              <button onClick={saveRecord} className="flex-1 p-3 rounded-lg bg-blue-600 text-white font-bold">Confirmar</button>
            </div>
          </div>
        )}

        {view === 'managers' && (
          <div className="max-w-md mx-auto bg-white p-6 rounded-xl shadow-lg border border-slate-100">
            <h2 className="font-bold text-xl mb-6 text-slate-800">Gerir Equipa</h2>
            
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 mb-6">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-xs font-bold text-slate-500 uppercase">{editingManager ? 'Editar Gestor' : 'Adicionar Novo'}</h3>
                {editingManager && <button onClick={() => { setEditingManager(null); setNewName(''); setNewPin(''); }} className="text-xs text-red-500 underline">Cancelar Edição</button>}
              </div>
              
              <div className="flex flex-col gap-3">
                <input value={newName} onChange={e=>setNewName(e.target.value)} placeholder="Nome" className="border p-2 rounded-lg"/>
                <input value={newPin} onChange={e=>setNewPin(e.target.value)} placeholder="PIN (4 dígitos)" maxLength={4} className="border p-2 rounded-lg"/>
                
                <div className="border-t pt-3 mt-1">
                  <label className="flex items-center gap-2 text-sm text-slate-700 font-bold mb-2">
                    <input 
                      type="checkbox" 
                      checked={editingManager?.useCustomTiers || false} 
                      onChange={(e) => setEditingManager(prev => prev ? { ...prev, useCustomTiers: e.target.checked } : null)}
                      disabled={!editingManager}
                    />
                    Usar Tabela Personalizada?
                  </label>
                  
                  {!editingManager && <p className="text-[10px] text-slate-400 italic">Crie o gestor primeiro para configurar taxas específicas.</p>}

                  {editingManager?.useCustomTiers && (
                    <div className="bg-white p-2 rounded border space-y-2">
                      <p className="text-[10px] text-blue-600 font-bold">Regras deste Gestor:</p>
                      {(editingManager.customTiers || []).map((t, idx) => (
                        <div key={idx} className="flex gap-1 items-center">
                          <span className="text-[10px]">Até</span>
                          <input type="number" value={t.limit} onChange={e => {
                            const newTiers = [...(editingManager.customTiers || [])];
                            newTiers[idx].limit = parseFloat(e.target.value);
                            setEditingManager({ ...editingManager, customTiers: newTiers });
                          }} className="w-16 border p-1 rounded text-xs" />
                          <span className="text-[10px]">=</span>
                          <input type="number" value={t.rate} onChange={e => {
                            const newTiers = [...(editingManager.customTiers || [])];
                            newTiers[idx].rate = parseFloat(e.target.value);
                            setEditingManager({ ...editingManager, customTiers: newTiers });
                          }} className="w-10 border p-1 rounded text-xs" />
                          <span className="text-[10px]">%</span>
                          <button onClick={() => {
                             const newTiers = [...(editingManager.customTiers || [])];
                             newTiers.splice(idx, 1);
                             setEditingManager({ ...editingManager, customTiers: newTiers });
                          }}><X size={12} className="text-red-500"/></button>
                        </div>
                      ))}
                      <button onClick={() => {
                        const newTiers = [...(editingManager.customTiers || []), { limit: 0, rate: 0 }];
                        setEditingManager({ ...editingManager, customTiers: newTiers });
                      }} className="text-[10px] bg-blue-50 text-blue-600 px-2 py-1 rounded w-full">+ Adicionar Faixa</button>
                    </div>
                  )}
                </div>

                <button onClick={saveManager} className="bg-green-600 text-white p-2 rounded-lg font-bold mt-2">
                  {editingManager ? 'Atualizar Gestor' : 'Salvar Novo'}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {managers.map(m => (
                <div key={m.id} className={`flex justify-between items-center p-3 border rounded-lg ${editingManager?.id === m.id ? 'border-blue-500 bg-blue-50' : 'bg-white'}`}>
                  <div className="flex items-center gap-3">
                    <UserCheck size={16} className="text-slate-600"/>
                    <div>
                      <div className="font-bold">{m.name}</div>
                      {m.useCustomTiers && <div className="text-[10px] text-purple-600 flex items-center gap-1"><Sparkles size={10}/> Taxas Personalizadas</div>}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => { 
                      setEditingManager({ ...m, customTiers: m.customTiers || [] }); 
                      setNewName(m.name); 
                      setNewPin(m.pin || ''); 
                    }} className="text-blue-400 hover:text-blue-600 p-1"><Edit3 size={18}/></button>
                    <button onClick={()=>deleteManager(m.id)} className="text-red-300 hover:text-red-500 p-1"><Trash2 size={18}/></button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {view === 'settings' && (
          <div className="max-w-md mx-auto bg-white p-6 rounded-xl shadow-lg border space-y-6">
            <h2 className="font-bold text-xl flex gap-2 items-center"><Settings className="text-slate-600"/> Configurações</h2>
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-500 uppercase">Chave API Gemini</label>
              <input type="text" value={apiKey} onChange={e=>setApiKey(e.target.value)} className="w-full border p-2 rounded-lg"/>
              <button onClick={()=>{localStorage.setItem('gemini_key', apiKey); alert('Chave Salva!');}} className="w-full bg-purple-600 text-white p-2 rounded-lg font-bold">Salvar IA</button>
            </div>
            <hr/>
            {user === 'admin' && (
              <div className="space-y-6">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-500 uppercase">Meta Mensal (R$)</label>
                  <input type="number" value={confGoal} onChange={e=>setConfGoal(e.target.value)} className="w-full border p-2 rounded-lg"/>
                </div>
                
                {/* Tabela de Tarifas */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-slate-500 uppercase">Tabela Global (Padrão)</label>
                    <button onClick={() => setConfTiers([...confTiers, { limit: 0, rate: 0 }])} className="text-xs bg-blue-50 text-blue-600 px-2 py-1 rounded font-bold">+ Faixa</button>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-2 border space-y-2">
                    {confTiers.map((t, idx) => (
                      <div key={idx} className="flex gap-2 items-center">
                        <span className="text-xs text-slate-400 w-8">Até</span>
                        <input type="number" value={t.limit} onChange={(e) => handleUpdateTier(confTiers, setConfTiers, idx, 'limit', e.target.value)} className="w-full border p-1 rounded text-sm"/>
                        <span className="text-xs text-slate-400">=</span>
                        <div className="flex items-center w-20">
                          <input type="number" value={t.rate} onChange={(e) => handleUpdateTier(confTiers, setConfTiers, idx, 'rate', e.target.value)} className="w-full border p-1 rounded text-sm text-center"/>
                          <span className="text-xs ml-1">%</span>
                        </div>
                        <button onClick={() => handleRemoveTier(confTiers, setConfTiers, idx)} className="text-red-400"><X size={16}/></button>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-2 pt-4 border-t">
                  <label className="text-xs font-bold text-slate-500 uppercase">Nova Senha Admin</label>
                  <input type="text" value={confAdminPin} onChange={e=>setConfAdminPin(e.target.value)} className="w-full border p-2 rounded-lg"/>
                </div>
                <button onClick={saveConfig} className="w-full bg-slate-800 text-white p-3 rounded-lg font-bold">Atualizar Sistema</button>
              </div>
            )}
          </div>
        )}

        {view === 'chat' && (
          <div className="max-w-2xl mx-auto bg-white h-[600px] flex flex-col rounded-xl shadow-lg overflow-hidden border">
            <div className="bg-purple-600 text-white p-4 flex items-center gap-2 shadow"><Bot/> Assistente Financeiro</div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50">
              {chatMsg.map(msg => (
                <div key={msg.id} className={`flex ${msg.role==='user'?'justify-end':'justify-start'}`}>
                  <div className={`max-w-[80%] p-3 rounded-xl text-sm shadow-sm ${msg.role==='user'?'bg-purple-600 text-white rounded-tr-none':'bg-white border text-slate-800 rounded-tl-none'}`}>{msg.text}</div>
                </div>
              ))}
              {aiLoading && <div className="text-xs text-slate-400 p-2 animate-pulse">A pensar...</div>}
              <div ref={chatEndRef}/>
            </div>
            <form onSubmit={sendChat} className="p-3 border-t bg-white flex gap-2">
              <input value={chatInput} onChange={e=>setChatInput(e.target.value)} placeholder="Faça uma pergunta..." className="flex-1 border p-2 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none"/>
              <button disabled={aiLoading} className="bg-purple-600 text-white p-2 rounded-lg"><Send size={20}/></button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}