
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import CameraScanner, { CameraScannerHandle } from './components/CameraScanner';
import { analyzeInventoryImage } from './services/geminiService';
import { InventoryItem } from './types';

const App: React.FC = () => {
  const [isStarted, setIsStarted] = useState(false);
  const scannerRef = useRef<CameraScannerHandle>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [inventory, setInventory] = useState<Record<string, InventoryItem>>(() => {
    const saved = localStorage.getItem('smart_scan_inventory_v2');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        Object.keys(parsed).forEach(key => {
          parsed[key].lastDetected = new Date(parsed[key].lastDetected);
        });
        return parsed;
      } catch (e) { return {}; }
    }
    return {};
  });

  const [isProcessing, setIsProcessing] = useState(false);
  const [lastAnalysis, setLastAnalysis] = useState<string>('');
  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(null);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [zoomedImage, setZoomedImage] = useState<{ url: string, name: string, category: string } | null>(null);

  const compressImage = (base64Str: string, maxWidth = 120): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.src = base64Str;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = maxWidth / img.width;
        canvas.width = maxWidth;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem('smart_scan_inventory_v2', JSON.stringify(inventory));
    } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        const prunedInventory = { ...inventory };
        const keys = Object.keys(prunedInventory);
        if (keys.length > 0) {
          const oldestKey = keys.reduce((a, b) => 
            prunedInventory[a].lastDetected < prunedInventory[b].lastDetected ? a : b
          );
          delete prunedInventory[oldestKey].thumbnail;
          setInventory(prunedInventory);
        }
      }
    }
  }, [inventory]);

  const handleCapture = useCallback(async (base64Image: string) => {
    if (isProcessing) return;
    setIsProcessing(true);
    const fullResUri = `data:image/jpeg;base64,${base64Image}`;
    
    try {
      const targetName = selectedItemKey ? inventory[selectedItemKey]?.name : undefined;
      setLastAnalysis(targetName ? `Updating SKU: ${targetName}...` : 'Auditing environment...');
      const results = await analyzeInventoryImage(base64Image, targetName);
      
      if (!results || results.length === 0) {
        setLastAnalysis('Zero items detected');
        setIsProcessing(false);
        return;
      }

      const thumbUri = await compressImage(fullResUri);

      setInventory(prev => {
        const next = { ...prev };
        results.forEach(res => {
          if (!res.itemName) return;
          const key = res.itemName.toLowerCase().trim();
          
          if (selectedItemKey && res.itemName.toLowerCase().includes(targetName?.toLowerCase() || '')) {
            next[selectedItemKey] = {
              ...next[selectedItemKey],
              count: res.quantity,
              lastDetected: new Date(),
              thumbnail: thumbUri
            };
          } else if (!selectedItemKey) {
            if (next[key]) {
              next[key] = {
                ...next[key],
                count: res.quantity,
                lastDetected: new Date(),
                thumbnail: thumbUri
              };
            } else {
              next[key] = {
                id: Math.random().toString(36).substr(2, 9),
                name: res.itemName,
                category: res.category || 'General',
                count: res.quantity,
                minThreshold: 0,
                lastDetected: new Date(),
                confidence: res.confidence,
                thumbnail: thumbUri
              };
            }
          }
        });
        return next;
      });
      setLastAnalysis(`Update complete: ${results.length} unique SKU(s)`);
    } catch (err) {
      setLastAnalysis('Telemetry error');
    } finally {
      setIsProcessing(false);
    }
  }, [isProcessing, selectedItemKey, inventory]);

  const updateItemProperty = (key: string, property: keyof InventoryItem, value: any) => {
    if (!key) return;
    setInventory(prev => {
      const item = prev[key];
      if (!item) return prev;
      return { ...prev, [key]: { ...item, [property]: value } };
    });
  };

  const deleteItem = (key: string) => {
    if (!key) return;
    setInventory(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    if (selectedItemKey === key) setSelectedItemKey(null);
  };

  const groupedInventory = useMemo(() => {
    const groups: Record<string, InventoryItem[]> = {};
    Object.values(inventory).forEach((item: InventoryItem) => {
      if (!item) return;
      const cat = item.category || 'General';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(item);
    });
    return groups;
  }, [inventory]);

  const lowStockItems = useMemo(() => {
    return Object.values(inventory).filter((item: InventoryItem) => 
      item && (item.minThreshold ?? 0) > 0 && item.count <= (item.minThreshold ?? 0)
    );
  }, [inventory]);

  const sortedCategories = useMemo(() => Object.keys(groupedInventory).sort(), [groupedInventory]);

  if (!isStarted) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 text-center z-[1000] overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-indigo-600/20 blur-[120px] rounded-full animate-pulse" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-emerald-600/10 blur-[120px] rounded-full animate-pulse delay-700" />
        
        <div className="relative z-10 max-w-md w-full flex flex-col items-center gap-12">
          <div className="flex flex-col items-center">
            <div className="w-20 h-20 bg-indigo-600 rounded-3xl flex items-center justify-center text-white text-4xl mb-6 shadow-2xl shadow-indigo-500/20 ring-1 ring-white/20 animate-in zoom-in duration-500">
              <i className="fa-solid fa-bolt-lightning"></i>
            </div>
            <h1 className="text-5xl font-black text-white uppercase tracking-tighter leading-none mb-2 animate-in slide-in-from-bottom-4 duration-700">
              Smart<br/>Scan
            </h1>
            <p className="text-indigo-400 font-bold text-xs uppercase tracking-[0.4em] animate-in fade-in duration-1000 delay-300">
              AI Visual Terminal
            </p>
          </div>

          <div className="space-y-4 w-full animate-in fade-in slide-in-from-bottom-8 duration-700 delay-500">
            <div className="flex items-center gap-4 bg-white/5 border border-white/10 p-4 rounded-2xl text-left">
              <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white/60"><i className="fa-solid fa-eye text-xs"></i></div>
              <div>
                <h3 className="text-white font-bold text-xs uppercase">Zero-Entry Scanning</h3>
                <p className="text-white/40 text-[10px]">No barcodes required. Pure visual recognition.</p>
              </div>
            </div>
            <div className="flex items-center gap-4 bg-white/5 border border-white/10 p-4 rounded-2xl text-left">
              <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white/60"><i className="fa-solid fa-calculator text-xs"></i></div>
              <div>
                <h3 className="text-white font-bold text-xs uppercase">Intelligent Counting</h3>
                <p className="text-white/40 text-[10px]">Batch count SKU units with spatial awareness.</p>
              </div>
            </div>
            <div className="flex items-center gap-4 bg-white/5 border border-white/10 p-4 rounded-2xl text-left">
              <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white/60"><i className="fa-solid fa-bell text-xs"></i></div>
              <div>
                <h3 className="text-white font-bold text-xs uppercase">Proactive Logic</h3>
                <p className="text-white/40 text-[10px]">Threshold-based alerts you control.</p>
              </div>
            </div>
          </div>

          <button 
            onClick={() => setIsStarted(true)}
            className="group relative w-full py-5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-black uppercase tracking-[0.2em] text-sm transition-all shadow-xl shadow-indigo-900/40 active:scale-95 animate-in slide-in-from-bottom-12 duration-1000 delay-700"
          >
            Start Scanning!
            <div className="absolute inset-0 rounded-2xl ring-1 ring-white/50 group-hover:ring-white transition-all"></div>
          </button>

          <p className="text-white/20 text-[9px] font-bold uppercase tracking-widest">
            Ready for visual deployment v2.0
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 animate-in fade-in duration-700">
      {zoomedImage && (
        <div className="fixed inset-0 z-[100] bg-slate-950 flex flex-col p-4 animate-in fade-in duration-200" onClick={() => setZoomedImage(null)}>
          <img src={zoomedImage.url} className="w-full h-full object-contain rounded-xl" alt="Inspection" />
        </div>
      )}

      <div className="p-4 md:p-10 flex flex-col flex-1 max-w-6xl mx-auto w-full gap-6">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-indigo-200">
              <i className="fa-solid fa-bolt-lightning"></i>
            </div>
            <div>
              <h1 className="text-xl font-black uppercase tracking-tighter">Smart Scan</h1>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Active Terminal</p>
            </div>
          </div>
          <button 
            onClick={() => { if (resetConfirm) setInventory({}); setResetConfirm(!resetConfirm); }}
            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${resetConfirm ? 'bg-rose-500 text-white shadow-lg shadow-rose-200' : 'bg-slate-200 text-slate-500 hover:bg-slate-300'}`}
          >
            {resetConfirm ? 'Confirm Reset' : 'Reset System'}
          </button>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 flex-1">
          <div className="lg:col-span-5 flex flex-col gap-6">
            <div className="relative shadow-2xl rounded-3xl overflow-hidden border-8 border-white bg-white">
              <CameraScanner ref={scannerRef} onCapture={handleCapture} isScanning={isScanning} />
              {!isScanning && (
                <div className="absolute inset-0 glass flex flex-col items-center justify-center p-8 text-center z-10">
                  <button onClick={() => setIsScanning(true)} className="px-8 py-4 bg-indigo-600 text-white rounded-2xl font-black uppercase tracking-widest shadow-xl hover:bg-indigo-700 transition-colors">Activate Scanner</button>
                </div>
              )}
            </div>
            
            <button 
              onClick={() => scannerRef.current?.capture()}
              disabled={!isScanning || isProcessing}
              className={`py-6 rounded-3xl font-black uppercase tracking-widest shadow-lg transition-all ${!isScanning || isProcessing ? 'bg-slate-200' : 'bg-slate-900 text-white active:scale-[0.98] active:shadow-sm'}`}
            >
              {isProcessing ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : <i className="fa-solid fa-expand mr-2"></i>}
              {selectedItemKey ? 'Update Inventory' : 'Start Scan'}
            </button>

            <div className="px-6 py-4 bg-white rounded-2xl border border-slate-100 text-[10px] font-black uppercase tracking-widest text-slate-400 shadow-sm">
              {lastAnalysis || 'Scanner Standby'}
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col gap-6">
            {lowStockItems.length > 0 && (
              <div className="bg-rose-500 text-white p-6 rounded-[2rem] shadow-xl shadow-rose-200 animate-in slide-in-from-top-4">
                <h3 className="text-[10px] font-black uppercase tracking-widest mb-2 flex items-center gap-2">
                  <i className="fa-solid fa-triangle-exclamation"></i> Verified Supply Shortage
                </h3>
                <div className="flex flex-wrap gap-2">
                  {lowStockItems.map(i => <span key={i.id} className="bg-white/20 px-3 py-1 rounded-full text-[10px] font-bold">{i.name} ({i.count} / {i.minThreshold})</span>)}
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-8 pb-20">
              {sortedCategories.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-300">
                  <i className="fa-solid fa-box-open text-4xl mb-4"></i>
                  <p className="text-[10px] font-black uppercase tracking-widest">Inventory empty. Awaiting first scan.</p>
                </div>
              ) : (
                sortedCategories.map(category => (
                  <div key={category} className="space-y-4">
                    <div className="flex items-center gap-3">
                      <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-indigo-500">{category}</h3>
                      <div className="h-px flex-1 bg-slate-200"></div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {groupedInventory[category].map(item => {
                        if (!item.name) return null;
                        const itemKey = item.name.toLowerCase().trim();
                        const isSelected = selectedItemKey === itemKey;
                        const hasThreshold = (item.minThreshold ?? 0) > 0;
                        const isLow = hasThreshold && item.count <= (item.minThreshold ?? 0);

                        return (
                          <div 
                            key={item.id}
                            onClick={() => setSelectedItemKey(isSelected ? null : itemKey)}
                            className={`p-5 rounded-[2rem] transition-all border-2 cursor-pointer relative group/card ${isSelected ? 'bg-white border-slate-900 ring-4 ring-indigo-500/5' : isLow ? 'bg-rose-50 border-rose-200 shadow-lg shadow-rose-100/50 animate-pulse' : 'bg-white border-transparent shadow-sm hover:shadow-md'}`}
                          >
                            <div className="flex gap-4">
                              <div className="w-16 h-16 rounded-2xl bg-slate-100 flex-shrink-0 overflow-hidden border border-slate-100 shadow-inner" onClick={(e) => { e.stopPropagation(); item.thumbnail && setZoomedImage({url: item.thumbnail, name: item.name, category: item.category}); }}>
                                {item.thumbnail ? <img src={item.thumbnail} className="w-full h-full object-cover hover:scale-110 transition-transform" /> : <div className="w-full h-full flex items-center justify-center text-slate-300"><i className="fa-solid fa-box"></i></div>}
                              </div>
                              <div className="flex-1">
                                <h4 className="font-black uppercase text-xs tracking-tight truncate text-slate-800 pr-6">{item.name}</h4>
                                <div className="flex items-center gap-2 mt-1">
                                  <span className={`text-[7px] font-black px-2 py-0.5 rounded-full uppercase tracking-tighter ${!hasThreshold ? 'bg-slate-100 text-slate-400' : isLow ? 'bg-rose-500 text-white' : 'bg-emerald-100 text-emerald-600'}`}>
                                    {!hasThreshold ? 'Threshold Unset' : isLow ? 'Critical Low' : 'Sufficient'}
                                  </span>
                                </div>
                              </div>
                              <div className="text-right">
                                <div className={`text-2xl font-black tracking-tighter tabular-nums leading-none ${isLow ? 'text-rose-600' : 'text-slate-900'}`}>{item.count}</div>
                                <div className="text-[7px] font-black text-slate-400 uppercase tracking-widest mt-1">Units</div>
                              </div>
                            </div>
                            
                            <button 
                              onClick={(e) => { e.stopPropagation(); deleteItem(itemKey); }}
                              className="absolute top-4 right-4 w-7 h-7 bg-slate-100 hover:bg-rose-500 hover:text-white rounded-full flex items-center justify-center text-[10px] text-slate-400 transition-all opacity-0 group-hover/card:opacity-100 focus:opacity-100"
                            >
                              <i className="fa-solid fa-trash"></i>
                            </button>

                            {isSelected && (
                              <div className="mt-4 pt-4 border-t border-slate-100 space-y-4 animate-in fade-in slide-in-from-top-2" onClick={e => e.stopPropagation()}>
                                <div className="grid grid-cols-2 gap-4">
                                  <div className="space-y-1">
                                    <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest flex items-center gap-1">
                                      <i className="fa-solid fa-gear"></i> Set Threshold
                                    </label>
                                    <div className={`flex items-center gap-2 p-2 rounded-xl border transition-colors ${hasThreshold ? 'bg-rose-50 border-rose-100' : 'bg-slate-50 border-slate-100'}`}>
                                      <i className={`fa-solid fa-bell text-[10px] ${hasThreshold ? 'text-rose-500' : 'text-slate-300'}`}></i>
                                      <input 
                                        type="number" 
                                        placeholder="Ex: 10"
                                        value={item.minThreshold || ''} 
                                        onChange={(e) => updateItemProperty(itemKey, 'minThreshold', parseInt(e.target.value) || 0)}
                                        className="w-full bg-transparent font-black text-xs outline-none text-slate-900"
                                      />
                                    </div>
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Adjust Stock</label>
                                    <div className="flex items-center justify-between bg-slate-50 p-1.5 rounded-xl border border-slate-100">
                                      <button onClick={() => updateItemProperty(itemKey, 'count', Math.max(0, item.count - 1))} className="w-6 h-6 rounded-lg bg-white shadow-sm flex items-center justify-center text-[10px] text-slate-600 active:bg-slate-100"><i className="fa-solid fa-minus"></i></button>
                                      <span className="font-black text-xs px-2">{item.count}</span>
                                      <button onClick={() => updateItemProperty(itemKey, 'count', item.count + 1)} className="w-6 h-6 rounded-lg bg-white shadow-sm flex items-center justify-center text-[10px] text-slate-600 active:bg-slate-100"><i className="fa-solid fa-plus"></i></button>
                                    </div>
                                  </div>
                                </div>
                                <p className="text-[8px] font-bold text-slate-400 italic">
                                  {hasThreshold 
                                    ? `You'll be notified when supply hits ${item.minThreshold} units.` 
                                    : "Alerts are currently disabled for this item. Set a threshold above 0 to enable."}
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default App;
