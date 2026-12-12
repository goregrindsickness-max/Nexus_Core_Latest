import React, { useState, useMemo } from 'react';
import { 
  Search, 
  Plus, 
  Trash2, 
  StickyNote, 
  Tag, 
  MapPin, 
  Edit3,
  AlertTriangle,
  X,
  ChevronDown,
  Save,
  Clock,
  Filter
} from 'lucide-react';
import { Band, Sale, Show, TourNote } from '../../../types';
import { motion, AnimatePresence } from 'motion/react';
import TacticalRoadToolsPanel from './TacticalRoadToolsPanel';

interface TourNotesViewProps {
  notes: TourNote[];
  shows: Show[];
  onBack: () => void;
  onAddNote: () => void;
  onDeleteNote: (id: string) => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  onUpdateNote?: (id: string, updates: Partial<TourNote>) => void;
  onSubmitNote?: (payload: any) => Promise<any> | void;
  isOffline?: boolean;
  toolkitOnly?: boolean;
  activeBandId?: string;
  activeBand?: Band | null;
  sales?: Sale[];
  currentCoords?: { lat: number; lng: number } | null;
}

export default function TourNotesView({
  notes,
  shows,
  onBack: _onBack,
  onAddNote,
  onDeleteNote,
  triggerNotification,
  addLog,
  onUpdateNote,
  onSubmitNote,
  isOffline = false,
  toolkitOnly = false,
  activeBandId,
  activeBand = null,
  sales = [],
  currentCoords = null
}: TourNotesViewProps) {
  const NOTE_CATEGORIES = ["LOGISTICS", "SETTLEMENT", "STAFF", "COMP", "LOAD IN/OUT", "TECHNICAL", "PARKING", "VENUE", "CONTACT", "PAYMENT", "RESTOCK", "SECURITY", "CATERING", "GUEST LIST", "NOTE"];
  const NOTE_TAGS = ["URGENT", "IMPORTANT", "COMPLETE", "LOOK INTO", "NOTE"];

  // Search, Category, Urgency, and Show Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [activeTag, setActiveTag] = useState<string>('All');
  const [selectedShowFilter, setSelectedShowFilter] = useState<string>('All');

  // Inline Creation state
  const [showInlineCreate, setShowInlineCreate] = useState(false);
  const [newNoteText, setNewNoteText] = useState('');
  const [newNoteCategory, setNewNoteCategory] = useState('LOGISTICS');
  const [newNoteTagName, setNewNoteTagName] = useState('NOTE');
  const [newNoteShowId, setNewNoteShowId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Editing state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editFormData, setEditFormData] = useState<{
    text: string;
    category: string;
    tag_name: string;
    show_id: string;
  }>({ text: '', category: 'LOGISTICS', tag_name: 'NOTE', show_id: '' });

  // Notes state and helpers continue below

  // Get urgent notes for the warning rail at the top
  const urgentNotes = useMemo(() => {
    return notes.filter(n => n.tag_name?.toUpperCase() === 'URGENT');
  }, [notes]);

  // Search and Category Filters logic
  const filteredNotes = useMemo(() => {
    return notes.filter(note => {
      // Hide internal NEXUS storage notes from the UI
      if (note.category?.startsWith('NEXUS_')) return false;

      // Category matches
      if (activeCategory !== 'All') {
        if (note.category?.toUpperCase() !== activeCategory.toUpperCase()) return false;
      }

      // Tag/Priority matches
      if (activeTag !== 'All') {
        if ((note.tag_name || 'NOTE').toUpperCase() !== activeTag.toUpperCase()) return false;
      }

      // Show association matches
      if (selectedShowFilter !== 'All') {
        if (selectedShowFilter === 'Unassigned') {
          if (note.show_id) return false;
        } else {
          if (note.show_id !== selectedShowFilter) return false;
        }
      }

      // Search query matches
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesText = note.text.toLowerCase().includes(q);
        const matchesCategory = note.category?.toLowerCase().includes(q) || false;
        const matchesTag = note.tag_name?.toLowerCase().includes(q) || false;
        return matchesText || matchesCategory || matchesTag;
      }

      return true;
    });
  }, [notes, activeCategory, activeTag, selectedShowFilter, searchQuery]);

  // Helper to find associated show name
  const getShowName = (showId?: string) => {
    if (!showId) return null;
    const matched = shows.find(s => s.id === showId);
    return matched ? matched.name : null;
  };

  // Helper to find show city
  const getShowCity = (showId?: string) => {
    if (!showId) return '';
    const matched = shows.find(s => s.id === showId);
    return matched?.city ? `, ${matched.city}` : '';
  };

  // Handle direct inline note submission
  const handleInlineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!newNoteText.trim()) return;

    setIsSubmitting(true);
    addLog(`Creating custom survival log note: "${newNoteText.substring(0, 15)}..."`);

    try {
      const payload = {
        text: newNoteText.trim(),
        category: newNoteCategory,
        tag_name: newNoteTagName,
        show_id: newNoteShowId || undefined
      };

      if (onSubmitNote) {
        await onSubmitNote(payload);
        triggerNotification("Tactical survival log entry recorded!");
        addLog(`Successfully logged note: Category [${newNoteCategory}], Tag [${newNoteTagName}]`);
        setNewNoteText('');
        setNewNoteCategory('LOGISTICS');
        setNewNoteTagName('NOTE');
        setNewNoteShowId('');
        setShowInlineCreate(false);
      } else {
        // Fallback or legacy trigger
        triggerNotification("Note recorded (legacy redirect called)");
        onAddNote();
      }
    } catch (err: any) {
      addLog(`Failed to submit inline note: ${err.message || err}`);
      triggerNotification("Error recorded; note queued offline");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Toggle Edit Mode on a specific note
  const startEditing = (note: TourNote) => {
    setEditingNoteId(note.id);
    setEditFormData({
      text: note.text,
      category: note.category || 'LOGISTICS',
      tag_name: note.tag_name || 'NOTE',
      show_id: note.show_id || ''
    });
    addLog(`Entered inline note edit mode for Note ID [${note.id}]`);
  };

  // Cancel edit mode
  const cancelEditing = () => {
    setEditingNoteId(null);
    addLog("Cancelled note editing.");
  };

  // Apply note editing updates
  const saveNoteUpdates = async (id: string) => {
    if (!editFormData.text.trim()) {
      triggerNotification("Note content cannot be empty.");
      return;
    }

    addLog(`Saving updates to Note ID [${id}]`);
    try {
      if (onUpdateNote) {
        onUpdateNote(id, {
          text: editFormData.text.trim(),
          category: editFormData.category,
          tag_name: editFormData.tag_name,
          show_id: editFormData.show_id || undefined
        });
        triggerNotification(" survival entry updated!");
        addLog(`Successfully updated note ID [${id}] fields`);
        setEditingNoteId(null);
      } else {
        triggerNotification("Note editing callback not active on portal.");
      }
    } catch (err: any) {
      addLog(`Failed to update note ID [${id}]: ${err.message || err}`);
      triggerNotification("Failed to update note.");
    }
  };

  return (
    <div className={toolkitOnly ? "w-full text-zinc-100 flex flex-col font-sans relative" : "bg-[#0c0e12] min-h-screen text-zinc-100 flex flex-col font-sans pb-16 relative"}>
      
      {!toolkitOnly && (
        <>
          {/* HEADER BAR */}
          <div className="relative border-b border-zinc-900 pb-3 pt-3 flex flex-col items-center justify-center text-center bg-[#0f1116] sticky top-0 z-40 gap-2 shadow-lg">
            
            {/* Centered Title Lockup */}
            <div className="flex flex-col items-center text-center max-w-2xl mx-auto gap-2">
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-col items-center"
              >
                <h1 
                  className="text-3xl md:text-5xl font-display font-medium tracking-tight text-white uppercase text-center select-text leading-none"
                  style={{
                    textShadow: '0 0 12px rgba(239, 68, 68, 0.85), 0 0 24px rgba(239, 68, 68, 0.55), 0 0 36px rgba(185, 28, 28, 0.45)',
                    letterSpacing: '0.1em',
                    fontWeight: 950,
                    fontSize: '26px',
                    marginLeft: '0px',
                    marginTop: '0px'
                  }}
                >
                  Tour Notes
                </h1>
              </motion.div>
              <div className="max-w-[320px] mx-auto">
                <p 
                  className="text-zinc-400 font-mono tracking-wide leading-relaxed text-center"
                  style={{ marginTop: '-4px', fontSize: '10px' }}
                >
                  The ultimate road survival database. Log critical routing shifts, lock down immediate parking warnings, map out crew dinner logistics, and build a battle-tested daily journal from the frontline.
                </p>
              </div>
            </div>

          </div>
        </>
      )}

      <div className={toolkitOnly ? "w-full space-y-4" : "p-4 space-y-4 max-w-4xl mx-auto w-full"}>

        {!toolkitOnly && (
          <>
            {/* URGENT WARNING TICKER RAIL */}
            <AnimatePresence mode="popLayout">
          {urgentNotes.length > 0 ? (
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-red-950/20 border-2 border-red-500/40 rounded-2xl p-3.5 shadow-lg shadow-red-950/30 flex flex-col gap-2 relative overflow-hidden"
              id="urgent-warnings-console"
            >
              <div className="absolute top-0 right-0 w-32 h-32 bg-red-500/5 rounded-full blur-2xl" />
              <div className="flex items-center gap-2 border-b border-red-500/20 pb-2">
                <AlertTriangle className="w-5 h-5 text-red-500 animate-bounce" />
                <span className="text-[11px] font-mono tracking-wider font-extrabold text-red-400 uppercase">
                  CRITICAL DIRECTIVES & ROAD WARNINGS ({urgentNotes.length})
                </span>
              </div>
              <div className="max-h-24 overflow-y-auto space-y-2 pr-1 font-sans text-xs scrollbar-thin scrollbar-thumb-zinc-800">
                {urgentNotes.slice(0, 3).map((note, idx) => (
                  <div key={`${note.id}-${idx}`} className="text-zinc-300 flex items-start gap-1.5 leading-normal">
                    <span className="text-red-500 font-bold select-none">•</span>
                    <span className="flex-1 text-[11px]">
                      <strong className="text-red-400 uppercase font-mono mr-1">[{note.category}]:</strong> 
                      {note.text} {note.show_id && <span className="text-emerald-400 font-mono text-[9px]">({getShowName(note.show_id)})</span>}
                    </span>
                  </div>
                ))}
                {urgentNotes.length > 3 && (
                  <div className="text-[9px] font-mono text-zinc-500 text-right uppercase italic">
                    + {urgentNotes.length - 3} more critical alerts logged below
                  </div>
                )}
              </div>
            </motion.div>
          ) : (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="bg-zinc-950/40 border border-zinc-900/60 rounded-xl p-2 px-3 text-center text-[10px] font-mono text-zinc-500 flex items-center justify-center gap-2 tracking-wide"
              id="nominal-status-console"
            >
              <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>ALL CHANNELS SECURE — NO ACTIVE ROAD HAZARD CRITICAL DIRECTIVES REPORTED</span>
            </motion.div>
          )}
        </AnimatePresence>

        
                {/* TOP WORKSPACE: INLINE NOTE CREATOR */}
        <div className="border border-zinc-900 bg-[#0c0e12]/80 backdrop-blur rounded-2xl overflow-hidden shadow-inner">
          <button 
            type="button"
            onClick={() => setShowInlineCreate(!showInlineCreate)}
            className="w-full p-3 px-4 flex items-center justify-between text-left hover:bg-zinc-900/40 transition-colors border-b border-zinc-950 cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Plus className={`w-4 h-4 text-[#00ffcc] transition-transform ${showInlineCreate ? 'rotate-45' : ''}`} />
              <span className="text-[11px] font-mono tracking-widest font-black text-zinc-300 uppercase">
                Add Tour Note
              </span>
            </div>
            <span className="text-[9px] font-mono font-bold text-amber-500 bg-amber-500/10 px-2.5 py-0.5 rounded border border-amber-500/10">
              {showInlineCreate ? 'HIDE FORM' : 'ADD NOTE'}
            </span>
          </button>

          <AnimatePresence>
            {showInlineCreate && (
              <motion.form 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25 }}
                onSubmit={handleInlineSubmit}
                className="overflow-hidden border-t border-zinc-900/40 bg-zinc-950/30 p-4 space-y-3"
              >
                <div className="space-y-1">
                  <label className="text-[9px] font-mono text-zinc-550 uppercase tracking-widest font-bold">
                    Note Text *
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    placeholder="Log venue shifts, settlement details, parking warnings, catering guidelines, restock items etc..."
                    className="w-full bg-[#111319] border border-zinc-850 rounded-xl p-3 text-xs text-white placeholder-zinc-650 focus:outline-none focus:border-[#00ffcc] transition-colors font-sans"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Category select */}
                  <div className="space-y-1">
                    <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
                      Log System Element
                    </label>
                    <div className="relative">
                      <select
                        value={newNoteCategory}
                        onChange={(e) => setNewNoteCategory(e.target.value)}
                        className="w-full bg-[#111319] border border-zinc-850 rounded-xl p-2.5 text-[11px] text-zinc-300 focus:outline-none focus:border-[#00ffcc] font-mono uppercase tracking-wider cursor-pointer appearance-none"
                      >
                        {NOTE_CATEGORIES.map((cat, idx) => (
                          <option key={`${cat}-${idx}`} value={cat} className="bg-[#111319]">{cat}</option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-3 top-3.5 w-3 h-3 text-zinc-500 pointer-events-none" />
                    </div>
                  </div>

                  {/* Tag Name select */}
                  <div className="space-y-1">
                    <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
                      Directives / Priority
                    </label>
                    <div className="relative">
                      <select
                        value={newNoteTagName}
                        onChange={(e) => setNewNoteTagName(e.target.value)}
                        className="w-full bg-[#111319] border border-zinc-850 rounded-xl p-2.5 text-[11px] text-zinc-300 focus:outline-none focus:border-[#00ffcc] font-mono uppercase tracking-wider cursor-pointer appearance-none"
                      >
                        {NOTE_TAGS.map((tag, idx) => (
                          <option key={`${tag}-${idx}`} value={tag} className="bg-[#111319]">{tag}</option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-3 top-3.5 w-3 h-3 text-zinc-500 pointer-events-none" />
                    </div>
                  </div>

                  {/* Show assignment select */}
                  <div className="space-y-1">
                    <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
                      Assigned Show Location
                    </label>
                    <div className="relative">
                      <select
                        value={newNoteShowId}
                        onChange={(e) => setNewNoteShowId(e.target.value)}
                        className="w-full bg-[#111319] border border-zinc-850 rounded-xl p-2.5 text-[11px] text-zinc-300 focus:outline-none focus:border-[#00ffcc] font-mono cursor-pointer appearance-none text-ellipsis overflow-hidden whitespace-nowrap"
                      >
                        <option value="" className="bg-[#111319] font-mono uppercase text-[10px]">Unassigned / General</option>
                        {shows.map((s, sIdx) => (
                          <option key={`${s.id}-${sIdx}`} value={s.id} className="bg-[#111319] font-mono text-[10px]">
                            {s.name}{s.city ? ` - ${s.city}` : ''}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-3 top-3.5 w-3 h-3 text-zinc-500 pointer-events-none" />
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-zinc-900/30">
                  <button
                    type="button"
                    onClick={() => {
                      setNewNoteText('');
                      setShowInlineCreate(false);
                    }}
                    className="px-4 py-2 border border-zinc-800 hover:bg-zinc-900 rounded-xl text-xs font-mono font-bold text-zinc-500 hover:text-zinc-300 transition-colors uppercase"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || !newNoteText.trim()}
                    className={`${
                      isOffline 
                        ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/15' 
                        : 'bg-[#00ffcc] hover:bg-[#00e3b6] text-black'
                    } disabled:opacity-40 disabled:hover:bg-[#00ffcc] px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all uppercase flex items-center gap-1 cursor-pointer flex-row leading-none`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSubmitting ? 'Recording...' : isOffline ? 'Save Log to Device' : 'Commit to Survival Log'}</span>
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>
        </div>

        {/* SECTOR SEARCH & MULTI-DIMENSIONAL FILTER BOARD */}
        <div className="bg-[#111319] border border-[#0000ff] p-3 sm:p-4 rounded-2xl space-y-2.5 sm:space-y-3.5 shadow-md">
          
          {/* SEARCH BAR BOX */}
          <div className="relative">
            <input
              type="text"
              placeholder="Filter frontline logs database..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#0c0e12] border border-purple-500/30 rounded-xl py-3 pl-11 pr-4 text-xs text-white focus:outline-none focus:border-purple-400 font-mono transition-all placeholder-zinc-650"
            />
            <Search className="absolute left-4 top-3.5 w-4 h-4 text-purple-500/50" />
            
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-3.5 hover:text-white text-zinc-500"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 border-t border-zinc-900/40">
            {/* Show Specific Filter Dropdown */}
            <div className="flex flex-col gap-1">
              <span className="text-[8.5px] font-mono font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-1">
                <MapPin className="w-3 h-3 text-emerald-500" /> Filter by Venue Venue Assignment
              </span>
              <div className="relative">
                <select
                  value={selectedShowFilter}
                  onChange={(e) => setSelectedShowFilter(e.target.value)}
                  className="w-full bg-[#0c0e12] border border-purple-500/30 rounded-xl p-2.5 text-[11px] text-zinc-300 hover:text-white transition-colors focus:outline-none focus:border-purple-400 font-mono appearance-none cursor-pointer"
                >
                  <option value="All">All Show Locations</option>
                  <option value="Unassigned">Unassigned / General Notes</option>
                  {shows.map((s, sIdx) => (
                    <option key={`${s.id}-${sIdx}`} value={s.id}>{s.name} ({s.city || 'TBD'})</option>
                  ))}
                </select>
                <ChevronDown className="absolute right-3.5 top-3.5 w-3 h-3 text-zinc-500 pointer-events-none" />
              </div>
            </div>

            {/* Urgency Priority Filter pills */}
            <div className="flex flex-col gap-1">
              <span className="text-[8.5px] font-mono font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-1">
                <Tag className="w-3 h-3 text-amber-500" /> Filter by Incident Directive State
              </span>
              <div className="flex flex-nowrap overflow-x-auto gap-1.5 p-1.5 bg-[#0c0e12] rounded-xl border border-purple-500/30 items-center justify-start min-h-[38px] px-2 scrollbar-none">
                {['All', ...NOTE_TAGS].map((tag, idx) => {
                  const isActive = activeTag === tag;
                  return (
                    <button
                      key={`${tag}-${idx}`}
                      onClick={() => setActiveTag(tag)}
                      className={`text-[9px] uppercase font-mono px-2 py-1 rounded-md tracking-wider font-extrabold transition-all cursor-pointer shrink-0 ${
                        isActive 
                        ? tag === 'URGENT' ? 'bg-red-500/20 text-red-400 border border-red-500/30' :
                          tag === 'IMPORTANT' ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' :
                          tag === 'COMPLETE' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
                          'bg-[#00ffcc]/10 text-[#00ffcc] border border-[#00ffcc]/20'
                        : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900/30'
                      }`}
                    >
                      {tag === 'URGENT' ? '🚨 URGENT' : tag}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* CATEGORY SELECTOR PILLS CAROUSEL */}
          <div className="space-y-1 pt-1.5 border-t border-zinc-900/40">
            <span className="text-[8.5px] font-mono font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-1">
              <Filter className="w-3 h-3 text-purple-400" /> Log Category Focus Segment
            </span>
            <div className="flex gap-2.5 overflow-x-auto pb-1 scrollbar-none">
              {['All', ...NOTE_CATEGORIES].map((cat, idx) => {
                const isActive = activeCategory === cat;
                return (
                  <button
                    key={`${cat}-${idx}`}
                    onClick={() => setActiveCategory(cat)}
                    className={`py-2 px-3 text-[10px] font-mono font-bold uppercase tracking-wider transition-all whitespace-nowrap relative shrink-0 cursor-pointer rounded-lg border ${
                      isActive 
                        ? 'text-[#00ffcc] bg-[#00ffcc]/5 border-[#00ffcc]/35' 
                        : 'text-zinc-400 bg-zinc-900/40 border-zinc-850 hover:text-zinc-200 hover:bg-zinc-900/80'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* LIST OF NOTATIONS CARDS */}
        <div className="space-y-3.5 mt-2">
          {filteredNotes.length > 0 ? (
            filteredNotes.map((note, idx) => {
              const showName = getShowName(note.show_id);
              const showCity = getShowCity(note.show_id);
              const isEditing = editingNoteId === note.id;

              return (
                <div 
                  key={`${note.id}-${idx}`}
                  className={`bg-[#111319] border-2 rounded-2xl p-4.5 space-y-3 relative overflow-hidden group transition-all shadow-md ${
                    note.tag_name === 'URGENT' ? 'border-red-500/65 bg-red-950/5 shadow-lg shadow-red-950/20 hover:border-red-500' :
                    note.tag_name === 'COMPLETE' ? 'border-emerald-500/50 bg-[#111915]/20 hover:border-emerald-500' :
                    note.tag_name === 'IMPORTANT' ? 'border-amber-500/65 bg-amber-950/5 hover:border-amber-500' :
                    note.tag_name === 'LOOK INTO' ? 'border-blue-500/55 bg-blue-950/5 hover:border-blue-500' :
                    'border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <AnimatePresence mode="wait">
                    {isEditing ? (
                      /* EDITING COMPONENT MODE */
                      <motion.div 
                        key={`edit-pane-${note.id || idx}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="space-y-3 font-sans"
                      >
                        <div className="flex items-center gap-1.5 pb-2 border-b border-zinc-900">
                          <Edit3 className="w-4 h-4 text-[#00ffcc]" />
                          <span className="text-[10px] font-mono uppercase tracking-widest text-zinc-400 font-extrabold">
                            Update Survival Broadcast details
                          </span>
                        </div>

                        {/* Edit Text content */}
                        <div className="space-y-1">
                          <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
                            Incident Narrative
                          </label>
                          <textarea
                            value={editFormData.text}
                            onChange={(e) => setEditFormData(prev => ({ ...prev, text: e.target.value }))}
                            rows={3}
                            className="w-full bg-[#0c0e12] border border-zinc-800 p-2 text-xs rounded-xl text-white font-sans focus:outline-none focus:border-[#00ffcc]"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {/* Category select */}
                          <div className="space-y-1">
                            <label className="text-[8.5px] font-mono text-zinc-500 uppercase font-black">Category</label>
                            <select
                              value={editFormData.category}
                              onChange={(e) => setEditFormData(prev => ({ ...prev, category: e.target.value }))}
                              className="w-full bg-[#0c0e12] border border-zinc-855 rounded-xl p-2 text-xs text-zinc-200 uppercase font-mono cursor-pointer"
                            >
                              {NOTE_CATEGORIES.map((cat, idx) => (
                                <option key={`${cat}-${idx}`} value={cat}>{cat}</option>
                              ))}
                            </select>
                          </div>

                          {/* Tag selector */}
                          <div className="space-y-1">
                            <label className="text-[8.5px] font-mono text-zinc-500 uppercase font-black">Directive Priority</label>
                            <select
                              value={editFormData.tag_name}
                              onChange={(e) => setEditFormData(prev => ({ ...prev, tag_name: e.target.value }))}
                              className="w-full bg-[#0c0e12] border border-zinc-855 rounded-xl p-2 text-xs text-zinc-200 uppercase font-mono cursor-pointer"
                            >
                              {NOTE_TAGS.map((tag, idx) => (
                                <option key={`${tag}-${idx}`} value={tag}>{tag}</option>
                              ))}
                            </select>
                          </div>

                          {/* Show select */}
                          <div className="space-y-1">
                            <label className="text-[8.5px] font-mono text-zinc-500 uppercase font-black">Show Assignment</label>
                            <select
                              value={editFormData.show_id}
                              onChange={(e) => setEditFormData(prev => ({ ...prev, show_id: e.target.value }))}
                              className="w-full bg-[#0c0e12] border border-zinc-855 rounded-xl p-2 text-xs text-zinc-200 font-mono cursor-pointer text-ellipsis"
                            >
                              <option value="">Unassigned</option>
                              {shows.map((s, sIdx) => (
                                <option key={`${s.id}-${sIdx}`} value={s.id}>{s.name} ({s.city || 'TBD'})</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-900/30">
                          <button
                            type="button"
                            onClick={cancelEditing}
                            className="px-3 py-1.5 border border-zinc-850 text-[10px] font-mono bg-zinc-900 text-zinc-400 hover:text-white rounded-lg transition-all"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => saveNoteUpdates(note.id)}
                            className={`px-3.5 py-1.5 ${
                              isOffline 
                                ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/15' 
                                : 'bg-[#00ffcc] hover:bg-[#00e3b6] text-black'
                            } text-[10px] font-mono font-bold rounded-lg transition-all flex items-center gap-1 uppercase leading-none cursor-pointer`}
                          >
                            <Save className="w-3 h-3" />
                            <span>{isOffline ? 'Save to Device' : 'Save Log'}</span>
                          </button>
                        </div>
                      </motion.div>
                    ) : (
                      /* STANDARD SHOW NOTE CARD */
                      <motion.div 
                        key={`view-pane-${note.id || idx}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="space-y-3"
                      >
                        <div className="flex justify-between items-start">
                          <span className="text-[9px] font-mono uppercase text-amber-400 tracking-wider font-extrabold bg-amber-400/5 px-2.5 py-0.5 rounded-md border border-amber-400/10 shadow-sm">
                            {note.category}
                          </span>
                          <span className="text-[9px] font-mono text-zinc-500 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-zinc-650" />
                            {new Date(note.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                          </span>
                        </div>

                        {/* Show assignment Indicator */}
                        {showName && (
                          <div className="flex items-center gap-1.5 text-[9px] font-mono text-emerald-400 bg-emerald-950/25 px-2.5 py-1 rounded border border-emerald-900/30 w-fit shadow-inner">
                            <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                            <span>Assigned: <strong>{showName}</strong>{showCity}</span>
                          </div>
                        )}

                        <p className="text-xs text-zinc-250 leading-relaxed font-sans whitespace-pre-wrap selection:bg-[#00ffcc] selection:text-black">
                          {note.text}
                        </p>

                        <div className="flex justify-between items-center pt-2.5 border-t border-zinc-900/60 text-[10px] text-zinc-500">
                          <div className={`flex items-center gap-1.5 font-mono border px-2.5 py-0.5 rounded-md shadow-sm ${
                            note.tag_name === 'URGENT' ? 'bg-red-500/10 text-red-500 border-red-500/20 ring-1 ring-red-500/10' :
                            note.tag_name === 'COMPLETE' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' :
                            note.tag_name === 'IMPORTANT' ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
                            note.tag_name === 'LOOK INTO' ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' :
                            'bg-zinc-500/10 text-zinc-400 border-zinc-500/20'
                          }`}>
                            <Tag className="w-3 h-3 text-current" />
                            <span className="uppercase text-[8px] font-black tracking-widest">{note.tag_name || 'NOTE'}</span>
                          </div>

                          <div className="flex gap-2">
                            {/* Inline Edit button */}
                            <button
                              onClick={() => startEditing(note)}
                              className="px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800 hover:border-zinc-700 text-[9px] font-mono uppercase font-black transition-all flex items-center gap-1 cursor-pointer"
                              title="Update incident entry fields inline"
                            >
                              <Edit3 className="w-2.5 h-2.5" />
                              <span>Edit Mode</span>
                            </button>

                            <button 
                              onClick={() => onDeleteNote(note.id)}
                              className="p-1 px-2.5 rounded bg-red-950/25 text-red-400 hover:bg-red-900/30 border border-red-900/10 text-[9px] font-mono uppercase font-black transition-colors flex items-center gap-1 cursor-pointer"
                              title="Delete Note"
                            >
                              <Trash2 className="w-3 h-3 text-red-400 shrink-0" />
                              Delete
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })
          ) : (
            <div className="py-6 bg-zinc-950/20 rounded-2xl border border-dashed border-zinc-900 text-center text-xs text-zinc-650 font-mono space-y-2.5 flex flex-col items-center justify-center">
              <StickyNote className="w-8 h-8 text-zinc-800" />
              <span>No matching tour notes discovered in active indices.</span>
              {(searchQuery || activeCategory !== 'All' || activeTag !== 'All' || selectedShowFilter !== 'All') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory('All');
                    setActiveTag('All');
                    setSelectedShowFilter('All');
                  }}
                  className="px-3 py-1 text-[10px] text-[#00ffcc] bg-[#00ffcc]/5 border border-[#00ffcc]/20 rounded-full hover:bg-[#00ffcc]/15 transition-colors uppercase font-bold cursor-pointer"
                >
                  Reset All Filters
                </button>
              )}
            </div>
          )}
        </div>
          </>
        )}
        <TacticalRoadToolsPanel
          activeBandId={activeBandId}
          activeBand={activeBand}
          shows={shows}
          sales={sales}
          currentCoords={currentCoords}
          triggerNotification={triggerNotification}
          addLog={addLog}
        />
      </div>

      {!toolkitOnly && (
        /* FLOAT ACTION BUTTON FOR NOTES WRAPPER (HI FIDELITY ACCORDING TO SCREENSHOT 2) */
        <div className="fixed bottom-26 right-5 z-40 flex items-center gap-2">
          <span className="bg-[#111319]/90 border border-zinc-800 backdrop-blur-md px-3 py-1.5 rounded-full text-[9px] font-mono tracking-widest uppercase font-bold text-[#00ffcc] shadow-xl">
            ADD NEW NOTE
          </span>
          <button
            onClick={onAddNote}
            className="w-13 h-13 rounded-full bg-amber-500 hover:bg-amber-400 text-black shadow-2xl flex items-center justify-center hover:scale-105 active:scale-95 transition-all outline-none border-2 border-amber-600/30 ring-4 ring-amber-500/10 cursor-pointer"
            title="Add Custom Note"
          >
            <Plus className="w-7 h-7 text-black stroke-[3]" />
          </button>
        </div>
      )}

    </div>
  );
}
