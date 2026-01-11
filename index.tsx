
import React, { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { 
  Upload, 
  FileAudio, 
  CheckCircle2, 
  AlertCircle, 
  ChevronRight, 
  Target, 
  Lightbulb, 
  RotateCcw,
  BarChart3,
  Settings2,
  Plus,
  X,
  Trash2,
  Table as TableIcon,
  Check,
  Folder,
  ChevronDown,
  ChevronUp,
  Edit2,
  Save,
  Clock
} from 'lucide-react';
import { GoogleGenAI, Type } from "@google/genai";

// --- Типы данных ---
type TemplateCategory = 'inbound' | 'cold' | 'followup';

const CATEGORY_LABELS: Record<TemplateCategory, string> = {
  inbound: 'Входящие',
  cold: 'Холодные',
  followup: 'Повторные исходящие'
};

interface AnalysisResult {
  score: number;
  comparison: {
    criterion: string;
    satisfied: boolean;
    feedback: string;
  }[];
  missedOpportunities: string[];
  nextSteps: string[];
  summary: string;
}

interface Template {
  id: string;
  name: string;
  category: TemplateCategory;
  criteria: string[];
}

interface SavedAnalysis {
  id: string;
  title: string;
  fileName: string;
  category: TemplateCategory;
  templateName: string;
  result: AnalysisResult;
  date: string;
}

// --- Константы ---
const DEFAULT_TEMPLATES: Template[] = [
  {
    id: '1',
    name: 'Стандартные входящие',
    category: 'inbound',
    criteria: [
      'Приветствие и представление компании',
      'Выявление потребностей',
      'Презентация продукта',
      'Работа с возражениями',
      'Закрытие на следующий шаг'
    ]
  },
  {
    id: '2',
    name: 'Первичный холодный звонок',
    category: 'cold',
    criteria: [
      'Крючок (внимание в первые 5 сек)',
      'Проверка на уместность звонка',
      'Ценностное предложение',
      'Обработка "Нам ничего не надо"',
      'Назначение встречи'
    ]
  },
  {
    id: '3',
    name: 'Повторный звонок (Follow-up)',
    category: 'followup',
    criteria: [
      'Ссылка на прошлую договоренность',
      'Уточнение статуса решения',
      'Снятие новых барьеров',
      'Обсуждение конкретных условий',
      'Согласование даты оплаты/подписания'
    ]
  }
];

const API_KEY = process.env.API_KEY || '';

// --- Компоненты ---

const App: React.FC = () => {
  const [templates, setTemplates] = useState<Template[]>(() => {
    const saved = localStorage.getItem('sales_templates');
    return saved ? JSON.parse(saved) : DEFAULT_TEMPLATES;
  });
  
  const [history, setHistory] = useState<SavedAnalysis[]>(() => {
    const saved = localStorage.getItem('sales_analysis_history');
    return saved ? JSON.parse(saved) : [];
  });

  const [selectedTemplate, setSelectedTemplate] = useState<Template>(templates[0]);
  const [file, setFile] = useState<File | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [activeAnalysis, setActiveAnalysis] = useState<SavedAnalysis | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  
  // Naming state for new analysis
  const [customTitle, setCustomTitle] = useState('');
  const [isEditingTitle, setIsEditingTitle] = useState(false);

  // Sidebar Folders State
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({
    inbound: true,
    cold: true,
    followup: true,
    templates: false
  });

  // Google Sheets Integration State
  const [sheetsWebhookUrl, setSheetsWebhookUrl] = useState(() => localStorage.getItem('sheets_webhook_url') || '');
  const [isExporting, setIsExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);

  // Модальные окна
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [newTplCategory, setNewTplCategory] = useState<TemplateCategory>('inbound');
  const [newTplCriteria, setNewTplCriteria] = useState<string[]>(['']);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    localStorage.setItem('sales_templates', JSON.stringify(templates));
  }, [templates]);

  useEffect(() => {
    localStorage.setItem('sales_analysis_history', JSON.stringify(history));
  }, [history]);

  useEffect(() => {
    localStorage.setItem('sheets_webhook_url', sheetsWebhookUrl);
  }, [sheetsWebhookUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile && selectedFile.type.startsWith('audio/')) {
      setFile(selectedFile);
      setAudioUrl(URL.createObjectURL(selectedFile));
      setActiveAnalysis(null);
      setError(null);
      setExportSuccess(false);
      setCustomTitle(selectedFile.name);
    } else if (selectedFile) {
      setError("Пожалуйста, загрузите аудиофайл (MP3, WAV, M4A и т.д.)");
    }
  };

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const base64String = (reader.result as string).split(',')[1];
        resolve(base64String);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const analyzeDialogue = async () => {
    if (!file) return;
    setIsAnalyzing(true);
    setError(null);
    setExportSuccess(false);

    try {
      const ai = new GoogleGenAI({ apiKey: API_KEY });
      const base64Audio = await fileToBase64(file);

      const prompt = `
        Проанализируй этот аудиофайл с диалогом менеджера по продажам.
        Тип звонка: ${CATEGORY_LABELS[selectedTemplate.category]}.
        Шаблон: ${selectedTemplate.name}.
        Сравни его со следующим шаблоном качества:
        ${selectedTemplate.criteria.map((c, i) => `${i + 1}. ${c}`).join('\n')}

        Предоставь детальный отчет на РУССКОМ ЯЗЫКЕ, включающий:
        1. Оценку качества от 0 до 100%.
        2. Разбор по каждому пункту критериев (выполнен или нет).
        3. Конкретные ошибки или упущенные возможности менеджера.
        4. План действий: что именно нужно сделать в следующем разговоре с ЭТИМ клиентом, чтобы продвинуть сделку.
      `;

      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [
          {
            parts: [
              { inlineData: { data: base64Audio, mimeType: file.type } },
              { text: prompt }
            ]
          }
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.NUMBER },
              comparison: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    criterion: { type: Type.STRING },
                    satisfied: { type: Type.BOOLEAN },
                    feedback: { type: Type.STRING }
                  },
                  required: ["criterion", "satisfied", "feedback"]
                }
              },
              missedOpportunities: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              nextSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              summary: { type: Type.STRING }
            },
            required: ["score", "comparison", "missedOpportunities", "nextSteps", "summary"]
          }
        }
      });

      const resultData: AnalysisResult = JSON.parse(response.text || '{}');
      
      const newAnalysis: SavedAnalysis = {
        id: Date.now().toString(),
        title: customTitle || file.name,
        fileName: file.name,
        category: selectedTemplate.category,
        templateName: selectedTemplate.name,
        result: resultData,
        date: new Date().toLocaleString('ru-RU')
      };

      setHistory([newAnalysis, ...history]);
      setActiveAnalysis(newAnalysis);
    } catch (err) {
      console.error(err);
      setError("Не удалось проанализировать диалог. Убедитесь, что запись четкая, и попробуйте снова.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const updateAnalysisTitle = (id: string, newTitle: string) => {
    const updatedHistory = history.map(item => 
      item.id === id ? { ...item, title: newTitle } : item
    );
    setHistory(updatedHistory);
    if (activeAnalysis?.id === id) {
      setActiveAnalysis({ ...activeAnalysis, title: newTitle });
    }
  };

  const moveAnalysisCategory = (id: string, newCat: TemplateCategory) => {
    const updatedHistory = history.map(item => 
      item.id === id ? { ...item, category: newCat } : item
    );
    setHistory(updatedHistory);
    if (activeAnalysis?.id === id) {
      setActiveAnalysis({ ...activeAnalysis, category: newCat });
    }
  };

  const deleteAnalysis = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Вы уверены, что хотите удалить этот анализ из истории?')) return;
    const updatedHistory = history.filter(item => item.id !== id);
    setHistory(updatedHistory);
    if (activeAnalysis?.id === id) {
      setActiveAnalysis(null);
      setFile(null);
    }
  };

  const exportToSheets = async () => {
    if (!activeAnalysis || !sheetsWebhookUrl) {
      alert("Пожалуйста, укажите URL Google Apps Script в настройках");
      return;
    }

    setIsExporting(true);
    try {
      const payload = {
        date: activeAnalysis.date,
        title: activeAnalysis.title,
        fileName: activeAnalysis.fileName,
        template: activeAnalysis.templateName,
        category: CATEGORY_LABELS[activeAnalysis.category],
        score: activeAnalysis.result.score,
        summary: activeAnalysis.result.summary,
        missedOpportunities: activeAnalysis.result.missedOpportunities.join('; '),
        nextSteps: activeAnalysis.result.nextSteps.join('; ')
      };

      await fetch(sheetsWebhookUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      setExportSuccess(true);
      setTimeout(() => setExportSuccess(false), 3000);
    } catch (err) {
      console.error("Export error:", err);
      alert("Ошибка при отправке данных.");
    } finally {
      setIsExporting(false);
    }
  };

  const addTemplate = () => {
    const newTpl: Template = {
      id: Date.now().toString(),
      name: newTplName || 'Новый шаблон',
      category: newTplCategory,
      criteria: newTplCriteria.filter(c => c.trim() !== '')
    };
    if (newTpl.criteria.length === 0) {
      alert("Добавьте хотя бы один критерий");
      return;
    }
    setTemplates([...templates, newTpl]);
    setIsModalOpen(false);
    setNewTplName('');
    setNewTplCriteria(['']);
  };

  const toggleFolder = (folder: string) => {
    setOpenFolders(prev => ({ ...prev, [folder]: !prev[folder] }));
  };

  const reset = () => {
    setFile(null);
    setAudioUrl(null);
    setActiveAnalysis(null);
    setError(null);
    setExportSuccess(false);
    setCustomTitle('');
  };

  const historyByFolder = {
    inbound: history.filter(item => item.category === 'inbound'),
    cold: history.filter(item => item.category === 'cold'),
    followup: history.filter(item => item.category === 'followup')
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col md:flex-row">
      {/* Боковая панель */}
      <aside className="w-full md:w-80 bg-slate-900 text-white p-6 flex flex-col shrink-0 border-r border-slate-800">
        <div className="flex items-center gap-2 mb-8">
          <div className="p-2 bg-blue-600 rounded-lg shadow-lg shadow-blue-600/20">
            <Target className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">SalesScale AI</h1>
        </div>

        <button 
          onClick={reset}
          className="flex items-center gap-3 w-full p-4 mb-8 rounded-2xl bg-blue-600 hover:bg-blue-700 transition-all font-bold shadow-lg shadow-blue-600/20 active:scale-95"
        >
          <BarChart3 className="w-5 h-5" />
          <span>Новый разбор</span>
        </button>

        <div className="flex-1 overflow-y-auto space-y-4 scrollbar-hide pr-1">
          {/* История по папкам */}
          <div className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] mb-4 px-2">История анализов</div>
          
          {(Object.keys(CATEGORY_LABELS) as TemplateCategory[]).map(catKey => (
            <div key={catKey} className="space-y-1">
              <button 
                onClick={() => toggleFolder(catKey)}
                className="flex items-center justify-between w-full p-2 px-3 hover:bg-slate-800/50 rounded-lg text-slate-400 group transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Folder className={`w-4 h-4 ${openFolders[catKey] ? 'text-blue-500 fill-blue-500/10' : ''}`} />
                  <span className={`text-xs font-bold uppercase ${openFolders[catKey] ? 'text-white' : ''}`}>{CATEGORY_LABELS[catKey]}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold opacity-50">{historyByFolder[catKey].length}</span>
                  {openFolders[catKey] ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </div>
              </button>
              
              {openFolders[catKey] && (
                <div className="pl-4 space-y-1 animate-in slide-in-from-top-2 duration-200">
                  {historyByFolder[catKey].length === 0 ? (
                    <div className="p-3 text-[10px] text-slate-600 italic">Пусто</div>
                  ) : (
                    historyByFolder[catKey].map(item => (
                      <div 
                        key={item.id}
                        onClick={() => { setActiveAnalysis(item); setFile(null); }}
                        className={`group flex items-center justify-between gap-2 w-full p-2.5 rounded-xl transition-all text-xs cursor-pointer ${
                          activeAnalysis?.id === item.id 
                            ? 'bg-blue-600/20 text-blue-400 border-l-2 border-blue-600' 
                            : 'text-slate-400 hover:text-white hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="truncate font-bold">{item.title}</span>
                          <span className="text-[8px] opacity-50 flex items-center gap-1"><Clock className="w-2 h-2" /> {item.date}</span>
                        </div>
                        <button 
                          onClick={(e) => deleteAnalysis(item.id, e)}
                          className="opacity-0 group-hover:opacity-100 p-1 hover:text-rose-400 transition-all"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          ))}

          {/* Шаблоны */}
          <div className="pt-6 border-t border-slate-800">
            <button 
              onClick={() => toggleFolder('templates')}
              className="flex items-center justify-between w-full p-2 px-3 hover:bg-slate-800/50 rounded-lg text-slate-400 transition-colors"
            >
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4" />
                <span className="text-xs font-bold uppercase">Шаблоны</span>
              </div>
              {openFolders.templates ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
            
            {openFolders.templates && (
              <div className="pl-4 mt-2 space-y-1 animate-in slide-in-from-top-2">
                {templates.map(t => (
                  <div 
                    key={t.id}
                    onClick={() => { setSelectedTemplate(t); reset(); }}
                    className={`flex items-center justify-between gap-2 w-full p-2.5 rounded-xl transition-all text-xs cursor-pointer border ${
                      selectedTemplate.id === t.id && !activeAnalysis
                        ? 'bg-emerald-600/10 text-emerald-400 border-emerald-600/50' 
                        : 'text-slate-400 border-transparent hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate font-medium">{t.name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Интеграция */}
          <div className="pt-6 border-t border-slate-800">
             <div className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] mb-4 px-2">Интеграция</div>
             <div className="px-2 space-y-3">
               <div className="flex flex-col gap-2">
                 <label className="text-[10px] text-slate-500 font-bold flex items-center gap-2">
                   <TableIcon className="w-3 h-3" /> GOOGLE SCRIPT URL
                 </label>
                 <input 
                   type="text"
                   value={sheetsWebhookUrl}
                   onChange={(e) => setSheetsWebhookUrl(e.target.value)}
                   placeholder="https://script.google.com/..."
                   className="w-full bg-slate-800 border border-slate-700 p-2 rounded-lg text-[10px] text-slate-300 focus:outline-none focus:border-blue-500"
                 />
               </div>
             </div>
          </div>
        </div>

        <button 
          onClick={() => setIsModalOpen(true)}
          className="mt-6 flex items-center justify-center gap-2 w-full p-4 rounded-2xl border border-slate-700 text-slate-400 hover:text-white hover:bg-slate-800 transition-all text-xs font-bold uppercase tracking-widest"
        >
          <Plus className="w-4 h-4" />
          <span>Новый шаблон</span>
        </button>
      </aside>

      {/* Основной контент */}
      <main className="flex-1 overflow-y-auto p-4 md:p-10 lg:p-12 relative">
        {!activeAnalysis && !isAnalyzing ? (
          <div className="max-w-4xl mx-auto space-y-10 animate-in fade-in duration-700">
            <header className="flex flex-col gap-2">
              <h2 className="text-4xl font-black text-slate-800 tracking-tight">Анализ диалога</h2>
              <p className="text-slate-500 text-lg flex items-center gap-2">
                Шаблон: <span className="text-blue-600 font-bold px-2 py-0.5 bg-blue-50 rounded-md">{selectedTemplate.name}</span>
              </p>
            </header>

            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-xs font-black text-slate-400 uppercase tracking-[0.2em]">Критерии проверки</h3>
                <span className="px-3 py-1 bg-slate-100 rounded-full text-[10px] font-bold text-slate-500 uppercase">{CATEGORY_LABELS[selectedTemplate.category]}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4">
                {selectedTemplate.criteria.map((c, i) => (
                  <div key={i} className="flex items-start gap-3 text-sm text-slate-600">
                    <CheckCircle2 className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                    <span>{c}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Название файла перед анализом */}
            {file && (
              <div className="bg-white p-6 rounded-3xl border border-blue-100 shadow-lg shadow-blue-500/5 animate-in slide-in-from-bottom-4">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2 px-1">Назовите этот разбор</label>
                <div className="flex gap-4">
                  <input 
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="Введите название..."
                    className="flex-1 p-4 rounded-xl bg-slate-50 border-2 border-transparent focus:border-blue-500 outline-none font-bold text-slate-700"
                  />
                </div>
              </div>
            )}

            {/* Зона загрузки */}
            <div 
              onClick={() => fileInputRef.current?.click()}
              className={`relative border-2 border-dashed rounded-[2.5rem] p-20 text-center transition-all cursor-pointer group
                ${file ? 'border-blue-500 bg-blue-50/20' : 'border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50 shadow-sm'}`}
            >
              <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept="audio/*" />
              <div className="max-w-md mx-auto flex flex-col items-center">
                <div className={`p-8 rounded-full mb-8 transition-all duration-500 shadow-xl ${file ? 'bg-blue-600 text-white scale-110' : 'bg-slate-100 text-slate-300'}`}>
                  {file ? <FileAudio className="w-12 h-12" /> : <Upload className="w-12 h-12" />}
                </div>
                {file ? (
                  <div className="animate-in zoom-in-95 duration-300">
                    <p className="text-2xl font-black text-slate-800 mb-10">{file.name}</p>
                    <button 
                      onClick={(e) => { e.stopPropagation(); analyzeDialogue(); }}
                      className="w-full py-5 px-12 bg-slate-900 text-white rounded-2xl font-black shadow-2xl hover:bg-blue-600 transition-all flex items-center justify-center gap-4 transform hover:-translate-y-1"
                    >
                      ЗАПУСТИТЬ AI-РАЗБОР
                      <ChevronRight className="w-6 h-6" />
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="text-2xl font-black text-slate-800">Загрузите запись звонка</p>
                    <p className="text-slate-500 mt-3 text-lg">Перетащите файл или кликните (MP3, WAV, M4A)</p>
                  </>
                )}
              </div>
            </div>

            {error && (
              <div className="p-5 bg-rose-50 border border-rose-100 text-rose-600 rounded-2xl flex items-center gap-4 animate-in shake">
                <AlertCircle className="w-6 h-6" />
                <p className="text-sm font-bold">{error}</p>
              </div>
            )}
          </div>
        ) : isAnalyzing ? (
          <div className="h-full flex flex-col items-center justify-center space-y-12 py-20">
            <div className="relative">
              <div className="w-40 h-40 border-[12px] border-slate-100 rounded-full"></div>
              <div className="w-40 h-40 border-[12px] border-blue-600 rounded-full border-t-transparent animate-spin absolute top-0 left-0"></div>
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-20 h-20 bg-blue-50 rounded-full flex items-center justify-center animate-pulse">
                   <Target className="w-10 h-10 text-blue-600" />
                </div>
              </div>
            </div>
            <div className="text-center max-w-md space-y-4">
              <h3 className="text-3xl font-black text-slate-800 tracking-tight">AI анализирует...</h3>
              <p className="text-slate-500 text-lg">Сравниваем диалог с чек-листом и готовим рекомендации.</p>
            </div>
          </div>
        ) : activeAnalysis && (
          <div className="max-w-6xl mx-auto space-y-10 animate-in fade-in slide-in-from-bottom-6 duration-700 pb-20">
            {/* Результаты - Шапка */}
            <div className="flex flex-col lg:flex-row gap-8">
              <div className="flex-1 bg-white p-10 rounded-[2.5rem] border border-slate-200 shadow-sm flex flex-col justify-between relative overflow-hidden">
                <div className="relative z-10">
                  <div className="flex justify-between items-start mb-6">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 mb-4">
                        <span className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-emerald-100 text-emerald-700 text-[10px] font-black rounded-full uppercase tracking-widest shadow-sm">
                          РАЗБОР ГОТОВ
                        </span>
                        {sheetsWebhookUrl && (
                           <button 
                             onClick={exportToSheets}
                             disabled={isExporting}
                             className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${
                               exportSuccess 
                               ? 'bg-emerald-600 text-white' 
                               : 'bg-slate-900 text-white hover:bg-blue-600 active:scale-95 disabled:opacity-50'
                             }`}
                           >
                             {isExporting ? 'Отправка...' : exportSuccess ? <Check className="w-3.5 h-3.5" /> : <TableIcon className="w-3.5 h-3.5" />}
                             {exportSuccess ? 'ОТПРАВЛЕНО' : 'В ТАБЛИЦЫ'}
                           </button>
                        )}
                      </div>
                      
                      {isEditingTitle ? (
                        <div className="flex items-center gap-2 mb-2">
                          <input 
                            type="text"
                            value={activeAnalysis.title}
                            onChange={(e) => updateAnalysisTitle(activeAnalysis.id, e.target.value)}
                            onBlur={() => setIsEditingTitle(false)}
                            onKeyDown={(e) => e.key === 'Enter' && setIsEditingTitle(false)}
                            autoFocus
                            className="text-4xl font-black text-slate-800 leading-tight bg-slate-50 border-b-2 border-blue-500 outline-none w-full"
                          />
                          <button onClick={() => setIsEditingTitle(false)} className="p-2 text-blue-600"><Save className="w-6 h-6" /></button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3 mb-2 group">
                          <h2 className="text-4xl font-black text-slate-800 leading-tight truncate">{activeAnalysis.title}</h2>
                          <button onClick={() => setIsEditingTitle(true)} className="p-2 text-slate-300 hover:text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity">
                            <Edit2 className="w-5 h-5" />
                          </button>
                        </div>
                      )}
                      
                      <div className="flex items-center gap-4 text-slate-400 text-xs font-bold">
                        <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {activeAnalysis.date}</span>
                        <span>•</span>
                        <span>Шаблон: {activeAnalysis.templateName}</span>
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                       <button onClick={reset} className="p-3 text-slate-300 hover:text-blue-600 hover:bg-blue-50 rounded-full transition-all">
                        <RotateCcw className="w-6 h-6" />
                      </button>
                    </div>
                  </div>
                  
                  {/* Перенос в папки прямо из отчета */}
                  <div className="flex gap-2 mb-8">
                    {(Object.keys(CATEGORY_LABELS) as TemplateCategory[]).map(cat => (
                      <button
                        key={cat}
                        onClick={() => moveAnalysisCategory(activeAnalysis.id, cat)}
                        className={`px-3 py-1.5 rounded-xl text-[9px] font-black border transition-all ${
                          activeAnalysis.category === cat 
                          ? 'bg-blue-600 text-white border-blue-600 shadow-md' 
                          : 'bg-white text-slate-400 border-slate-100 hover:border-blue-200'
                        }`}
                      >
                        {CATEGORY_LABELS[cat]}
                      </button>
                    ))}
                  </div>

                  <div className="bg-blue-600 text-white p-8 rounded-3xl shadow-2xl shadow-blue-600/30">
                    <h3 className="font-black flex items-center gap-3 mb-3 text-xl uppercase tracking-tighter italic">
                      <BarChart3 className="w-6 h-6" /> РЕЗЮМЕ ЗВОНКА
                    </h3>
                    <p className="text-base text-blue-50 leading-relaxed font-medium opacity-95">{activeAnalysis.result.summary}</p>
                  </div>
                </div>
              </div>

              <div className="w-full lg:w-96 bg-slate-900 text-white p-12 rounded-[2.5rem] flex flex-col items-center justify-center text-center shadow-2xl shrink-0">
                <div className="relative z-10 w-full">
                  <div className="relative mb-8 mx-auto flex items-center justify-center">
                    <svg className="w-56 h-56 transform -rotate-90">
                      <circle cx="112" cy="112" r="102" stroke="currentColor" strokeWidth="16" fill="transparent" className="text-slate-800" />
                      <circle 
                        cx="112" cy="112" r="102" stroke="currentColor" strokeWidth="16" fill="transparent" 
                        strokeDasharray={640}
                        strokeDashoffset={640 - (640 * (activeAnalysis.result.score || 0)) / 100}
                        className={`${(activeAnalysis.result.score || 0) > 75 ? 'text-emerald-400' : (activeAnalysis.result.score || 0) > 50 ? 'text-amber-400' : 'text-rose-400'} transition-all duration-1000 ease-out`}
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-7xl font-black tracking-tighter">{activeAnalysis.result.score}</span>
                      <span className="text-2xl font-black text-slate-500 -mt-2">%</span>
                    </div>
                  </div>
                  <p className="text-slate-400 font-black uppercase tracking-[0.3em] text-sm italic">SCORE</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
              <div className="bg-white p-10 rounded-[2.5rem] border border-slate-200 shadow-sm">
                <h3 className="text-2xl font-black text-slate-800 mb-10 flex items-center gap-4">
                  <div className="p-3 bg-blue-50 rounded-2xl"><CheckCircle2 className="w-7 h-7 text-blue-600" /></div>
                  Детальный чек-лист
                </h3>
                <div className="space-y-5">
                  {activeAnalysis.result.comparison.map((item, idx) => (
                    <div key={idx} className="p-6 rounded-3xl border border-slate-100 bg-slate-50/50 hover:bg-white hover:shadow-md transition-all duration-300">
                      <div className="flex items-start justify-between mb-3 gap-4">
                        <span className="font-black text-slate-700 text-base leading-tight flex-1">{item.criterion}</span>
                        {item.satisfied ? (
                          <span className="flex items-center gap-1.5 text-emerald-600 text-[10px] font-black uppercase bg-emerald-100 px-3 py-1.5 rounded-full shrink-0">
                            <Check className="w-3.5 h-3.5" /> ДА
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5 text-rose-500 text-[10px] font-black uppercase bg-rose-100 px-3 py-1.5 rounded-full shrink-0">
                            <X className="w-3.5 h-3.5" /> НЕТ
                          </span>
                        )}
                      </div>
                      <p className="text-slate-500 text-sm leading-relaxed font-medium italic">{item.feedback}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-10">
                <div className="bg-white p-10 rounded-[2.5rem] border border-slate-200 shadow-sm">
                  <h3 className="text-2xl font-black text-slate-800 mb-8 flex items-center gap-4">
                    <div className="p-3 bg-amber-50 rounded-2xl"><AlertCircle className="w-7 h-7 text-amber-500" /></div>
                    Ошибки менеджера
                  </h3>
                  <div className="space-y-4">
                    {activeAnalysis.result.missedOpportunities.map((op, i) => (
                      <div key={i} className="flex items-start gap-5 p-6 rounded-2xl border-l-[6px] border-amber-400 bg-amber-50/40 text-slate-800 text-base font-bold shadow-sm">
                        <span className="text-amber-500 opacity-40">{i + 1}</span>
                        <span className="leading-tight">{op}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white p-10 rounded-[2.5rem] border border-slate-200 shadow-sm">
                  <h3 className="text-2xl font-black text-slate-800 mb-8 flex items-center gap-4">
                    <div className="p-3 bg-emerald-50 rounded-2xl"><Lightbulb className="w-7 h-7 text-emerald-500" /></div>
                    План на следующий шаг
                  </h3>
                  <div className="space-y-4">
                    {activeAnalysis.result.nextSteps.map((step, i) => (
                      <div key={i} className="flex items-start gap-5 p-6 rounded-2xl border-l-[6px] border-emerald-400 bg-emerald-50/40 text-slate-800 text-base font-bold shadow-sm">
                        <span className="text-emerald-500 opacity-40">{i + 1}</span>
                        <span className="leading-tight">{step}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Модальное окно добавления шаблона */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-2xl rounded-[2.5rem] shadow-[0_30px_100px_rgba(0,0,0,0.3)] overflow-hidden animate-in zoom-in-95 duration-300">
            <div className="p-8 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h3 className="text-2xl font-black text-slate-800">Создание шаблона</h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-2 hover:bg-slate-200 rounded-full transition-all">
                <X className="w-6 h-6" />
              </button>
            </div>
            
            <div className="p-10 space-y-8 max-h-[65vh] overflow-y-auto custom-scrollbar">
              <div className="space-y-3">
                <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest px-1">Название шаблона</label>
                <input 
                  type="text" 
                  value={newTplName} 
                  onChange={e => setNewTplName(e.target.value)}
                  placeholder="Напр: Продажа ПО (B2B)"
                  className="w-full p-5 rounded-2xl bg-slate-100 border-2 border-transparent focus:border-blue-500 focus:bg-white transition-all font-bold text-slate-700 outline-none shadow-inner"
                />
              </div>

              <div className="space-y-3">
                <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest px-1">Категория</label>
                <div className="grid grid-cols-3 gap-3">
                  {(Object.keys(CATEGORY_LABELS) as TemplateCategory[]).map(cat => (
                    <button
                      key={cat}
                      onClick={() => setNewTplCategory(cat)}
                      className={`p-4 rounded-2xl text-[11px] font-black transition-all border-2 ${
                        newTplCategory === cat 
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xl shadow-blue-600/30' 
                          : 'bg-white text-slate-500 border-slate-100 hover:border-blue-200 hover:text-blue-500'
                      }`}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-5">
                <div className="flex justify-between items-center px-1">
                  <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Критерии качества</label>
                  <button 
                    onClick={() => setNewTplCriteria([...newTplCriteria, ''])}
                    className="text-[11px] font-black text-blue-600 hover:text-blue-700 flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> ДОБАВИТЬ ПУНКТ
                  </button>
                </div>
                <div className="space-y-3">
                  {newTplCriteria.map((c, idx) => (
                    <div key={idx} className="flex gap-3">
                      <input 
                        type="text" 
                        value={c} 
                        onChange={e => {
                          const next = [...newTplCriteria];
                          next[idx] = e.target.value;
                          setNewTplCriteria(next);
                        }}
                        placeholder={`Критерий ${idx + 1}`}
                        className="flex-1 p-4 rounded-2xl bg-slate-50 border border-slate-200 focus:border-blue-500 focus:bg-white transition-all text-sm font-bold text-slate-600 shadow-sm"
                      />
                      <button 
                        onClick={() => setNewTplCriteria(newTplCriteria.filter((_, i) => i !== idx))}
                        className="p-4 text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded-2xl transition-all"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-8 bg-slate-50 border-t border-slate-100 flex gap-5">
              <button 
                onClick={() => setIsModalOpen(false)}
                className="flex-1 py-5 text-slate-500 font-black hover:bg-slate-200 rounded-2xl transition-all uppercase tracking-widest text-xs"
              >
                Отмена
              </button>
              <button 
                onClick={addTemplate}
                className="flex-[2] py-5 bg-blue-600 text-white font-black rounded-2xl shadow-2xl shadow-blue-600/30 hover:bg-blue-700 transition-all uppercase tracking-widest text-xs"
              >
                Сохранить шаблон
              </button>
            </div>
          </div>
        </div>
      )}
      
      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: #f1f5f9;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #cbd5e1;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #94a3b8;
        }
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
      `}</style>
    </div>
  );
};

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(<App />);
}
