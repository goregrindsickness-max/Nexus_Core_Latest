import React, { useState, useEffect } from 'react';
import { 
  Download, 
  Smartphone, 
  CheckCircle2, 
  ArrowRight, 
  ShieldCheck,
  Globe,
  Loader2
} from 'lucide-react';
import { motion } from 'motion/react';
import { getSupabase } from '../supabase';
import { InstallInstructionsAccordion } from './InstallInstructionsAccordion';
import {
  MaintenanceEmblemCard,
  NexusBracketsSvgFallback,
  useMaintenanceCardState,
} from './common/MaintenanceEmblemCard';

const concertBg = "https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/High%20energy%20concert%202.png";
const nexusIconBrackets = "https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Nexus%20Icon%20brackets.png";
const nexusIconCircuits = "https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Nexus%20Icon%20Circuits.png";
const nexusIconBars = "https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Nexus%20Icon%20bars.png";
const nexusCoreLogoText = "https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Nexus%20Core%20Logo%20copy.png";

interface LandingViewProps {
  onEnterApp?: () => void;
}

interface Flash {
  id: number;
  x: number;
  y: number;
  scale: number;
}

export const LandingView: React.FC<LandingViewProps> = ({ onEnterApp }) => {
  const [flashes, setFlashes] = useState<Flash[]>([]);
  const [downloadState, setDownloadState] = useState<'idle' | 'downloading' | 'completed' | 'error'>('idle');
  const [apkFileName, setApkFileName] = useState('Nexus-Core-v1.5.4.apk');
  const [apkFileSize, setApkFileSize] = useState('28.1 MB');
  const [apkDownloadUrl, setApkDownloadUrl] = useState(
    'https://github.com/goregrindsickness-max/Nexus_Core_Latest/releases/download/Nexus-Core-v1.5.4/Nexus-Core-v1.5.4.apk'
  );
  const [logoFailed, setLogoFailed] = useState(false);
  const { showMaintenance, breakerSnapshot } = useMaintenanceCardState(logoFailed);

  // Auto-fetch latest GitHub release info dynamically
  useEffect(() => {
    fetch('https://api.github.com/repos/goregrindsickness-max/Nexus_Core_Latest/releases/latest')
      .then((res) => res.json())
      .then((data) => {
        if (data && Array.isArray(data.assets) && data.assets.length > 0) {
          const apkAsset = data.assets.find((a: any) => a.name.endsWith('.apk')) || data.assets[0];
          if (apkAsset) {
            if (apkAsset.name) setApkFileName(apkAsset.name);
            if (apkAsset.browser_download_url) setApkDownloadUrl(apkAsset.browser_download_url);
            if (apkAsset.size) {
              const sizeMB = (apkAsset.size / (1024 * 1024)).toFixed(1);
              setApkFileSize(`${sizeMB} MB`);
            }
          }
        }
      })
      .catch((err) => {
        console.warn('Could not fetch latest GitHub release info, using default v1.5.4 fallback', err);
      });
  }, []);

  // Concert crowd photography flashes (monochromatic/silver)
  useEffect(() => {
    const triggerFlash = () => {
      const newFlash: Flash = {
        id: Math.random(),
        x: Math.random() * 80 + 10,
        y: Math.random() * 60 + 15,
        scale: Math.random() * 1.6 + 0.6
      };

      setFlashes(prev => [...prev.slice(-3), newFlash]);

      setTimeout(() => {
        setFlashes(prev => prev.filter(f => f.id !== newFlash.id));
      }, 400);
    };

    const interval = setInterval(() => {
      if (Math.random() > 0.3) {
        triggerFlash();
        if (Math.random() > 0.7) {
          setTimeout(triggerFlash, 120);
        }
      }
    }, 600);

    return () => clearInterval(interval);
  }, []);

  const handleDownloadApk = () => {
    setDownloadState('downloading');
    try {
      const link = document.createElement('a');
      link.href = apkDownloadUrl;
      link.download = apkFileName;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setTimeout(() => {
        setDownloadState('completed');
        setTimeout(() => setDownloadState('idle'), 4000);
      }, 1200);
    } catch (err) {
      console.error('Download trigger error:', err);
      setDownloadState('error');
      setTimeout(() => setDownloadState('idle'), 3000);
    }
  };

  return (
    <div id="landing-page-container" className="min-h-screen w-full bg-[#090a0f] text-zinc-100 font-sans select-none flex flex-col items-center justify-between p-5 sm:p-6 relative isolate overflow-x-hidden overflow-y-auto">
      {/* Background concert photo with enhanced grayscale silhouette contrast */}
      <div 
        className="absolute inset-0 bg-cover bg-center bg-no-repeat opacity-30 filter grayscale contrast-150 brightness-[0.55] pointer-events-none z-0"
        style={{ backgroundImage: `url("${concertBg}")` }}
      />

      {/* Smooth #090a0f radial vignette + vertical stage framing */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,transparent_16%,rgba(9,10,15,0.68)_66%,#090a0f_96%)] pointer-events-none z-1" />
      <div className="absolute inset-0 bg-gradient-to-b from-[#090a0f]/85 via-transparent to-[#090a0f]/95 pointer-events-none z-1" />

      {/* Moving Concert Stage Lights */}
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none z-2 mix-blend-screen">
        <div className="stage-beam-cone stage-beam-cyan blur-[44px]" />
        <div className="stage-beam-cone stage-beam-emerald blur-[50px]" />
        <div className="stage-beam-cone stage-beam-violet blur-[56px]" />
        <div className="absolute -bottom-16 left-1/2 -translate-x-1/2 w-[340px] h-[140px] bg-gradient-to-t from-[#00ffcc]/15 via-cyan-500/8 to-transparent blur-[60px]" />
      </div>

      {/* Monochromatic Camera Flashes Effect (softened) */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-5 mix-blend-screen opacity-40">
        {flashes.map((flash, idx) => (
          <div key={`${flash.id}-${idx}`}>
            {/* Primary flash center core */}
            <motion.div
              className="absolute bg-white/85 rounded-full filter blur-[8px] shadow-[0_0_28px_14px_rgba(255,255,255,0.65)]"
              style={{
                left: `${flash.x}%`,
                top: `${flash.y}%`,
                width: '6px',
                height: '6px',
                transform: 'translate(-50%, -50%)',
              }}
              initial={{ scale: 0.2, opacity: 0 }}
              animate={{ scale: [1, flash.scale * 3.1, 0.1], opacity: [0, 0.85, 0.65, 0] }}
              transition={{ duration: 0.35, ease: "easeOut" }}
            />
            {/* Silver glow ring */}
            <motion.div
              className="absolute bg-white/10 rounded-full filter blur-[40px]"
              style={{
                left: `${flash.x}%`,
                top: `${flash.y}%`,
                width: '180px',
                height: '180px',
                transform: 'translate(-50%, -50%)',
              }}
              initial={{ scale: 0.1, opacity: 0 }}
              animate={{ scale: [0.1, flash.scale, flash.scale * 1.25, 0], opacity: [0, 0.6, 0.22, 0] }}
              transition={{ duration: 0.38, ease: "easeOut" }}
            />
          </div>
        ))}
        
        {flashes.length > 0 && (
          <motion.div 
            className="absolute inset-0 bg-white/[0.03] z-4 mix-blend-overlay pointer-events-none"
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          />
        )}
      </div>

      {/* Ambient signature green halo */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-[60%] w-[420px] h-[420px] bg-[#00ffcc] opacity-[0.07] rounded-full blur-[130px] pointer-events-none z-0" />

      {/* Main Hero & Emblem Container */}
      <main className="w-full max-w-md mx-auto flex flex-col items-center justify-center my-auto py-3 z-10">
        
        {/* Layered Emblem with Signature Green Glow */}
        <motion.div 
          className="relative flex items-center justify-center w-full my-1"
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, ease: "easeOut" }}
        >
          {/* Pulsing Signature Green Backlight */}
          <motion.div
            className="absolute inset-0 bg-[#00ffcc]/20 blur-[80px] rounded-full w-[240px] h-[240px] mx-auto pointer-events-none"
            animate={{ scale: [1, 1.15, 1], opacity: [0.25, 0.45, 0.25] }}
            transition={{ duration: 3.5, repeat: Infinity, ease: "easeInOut" }}
          />

          {showMaintenance ? (
            <MaintenanceEmblemCard variant="landing" breakerSnapshot={breakerSnapshot} />
          ) : (
            <div className="relative z-10 flex items-center justify-center w-[230px] h-[230px] sm:w-[270px] sm:h-[270px]">
              {logoFailed ? (
                <NexusBracketsSvgFallback className="w-full h-full p-3 drop-shadow-[0_0_16px_rgba(57,255,20,0.45)]" />
              ) : (
                <>
                  {/* 1. BRACKETS LAYER */}
                  <motion.img 
                    src={nexusIconBrackets} 
                    alt="Nexus Icon Brackets" 
                    className="absolute w-full h-full object-contain pointer-events-none z-10 drop-shadow-[0_0_12px_rgba(0,255,204,0.3)]"
                    referrerPolicy="no-referrer"
                    animate={{ opacity: [0.9, 1, 0.9] }}
                    transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                    onError={() => setLogoFailed(true)}
                  />

                  {/* 2. CIRCUITS LAYER with Signature Green Pulsing Glow */}
                  <motion.img 
                    src={nexusIconCircuits} 
                    alt="Nexus Icon Circuits" 
                    className="absolute w-full h-full object-contain pointer-events-none z-15"
                    referrerPolicy="no-referrer"
                    animate={{
                      filter: [
                        'drop-shadow(0 0 6px rgba(0,255,204,0.6)) drop-shadow(0 0 16px rgba(0,255,204,0.3)) brightness(1.2)',
                        'drop-shadow(0 0 18px rgba(0,255,204,0.95)) drop-shadow(0 0 35px rgba(0,255,204,0.6)) brightness(1.5)',
                        'drop-shadow(0 0 6px rgba(0,255,204,0.6)) drop-shadow(0 0 16px rgba(0,255,204,0.3)) brightness(1.2)'
                      ]
                    }}
                    transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />

                  {/* 3. BARS LAYER */}
                  <img 
                    src={nexusIconBars} 
                    alt="Nexus Icon Bars" 
                    className="absolute w-full h-full object-contain pointer-events-none z-20 drop-shadow-[0_0_8px_rgba(0,255,204,0.25)]"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                </>
              )}
            </div>
          )}
        </motion.div>

        {/* Branding Logo, Tagline & Feature Strip */}
        <motion.div 
          className="flex flex-col items-center justify-center text-center w-full mt-2 mb-4"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
        >
          <div className="flex items-center justify-center mb-2 w-full px-4 min-h-[42px]">
            <img 
              src={nexusCoreLogoText} 
              alt="Nexus Core Logo" 
              className="w-full max-w-[330px] sm:max-w-[390px] h-auto object-contain drop-shadow-[0_0_22px_rgba(0,255,204,0.35)]"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
                const parent = e.currentTarget.parentElement;
                if (parent && !parent.querySelector('.logo-text-fallback')) {
                  const fallbackDiv = document.createElement('div');
                  fallbackDiv.className = 'logo-text-fallback text-3xl sm:text-4xl font-black tracking-wider text-white font-display uppercase text-center [text-shadow:0_0_20px_rgba(0,255,204,0.6)]';
                  fallbackDiv.innerHTML = 'NEXUS<span class="text-[#00ffcc]">CORE</span>';
                  parent.appendChild(fallbackDiv);
                }
              }}
            />
          </div>
          <p className="text-zinc-300 font-mono text-[10px] sm:text-[11px] tracking-[0.13em] uppercase text-center max-w-xs sm:max-w-sm leading-relaxed font-semibold">
            HARDWIRED FOR THE UNDERGROUND: COMMAND, CREATE, AND DISTRIBUTE WITHOUT COMPROMISE.
          </p>
          <p className="mt-2 text-[9px] sm:text-[10px] font-mono font-medium tracking-[0.1em] sm:tracking-[0.13em] text-zinc-400/85 uppercase text-center whitespace-nowrap">
            LIVE POS • TOUR ROUTING • DISTRO • PROMOTER OPS
          </p>
        </motion.div>

        {/* Action Controls Section */}
        <motion.div 
          className="w-full space-y-2.5 mt-1"
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.35 }}
        >
          {/* Sleek Emerald-to-Teal APK Download Button with Inner Highlight */}
          <button
            type="button"
            onClick={handleDownloadApk}
            disabled={downloadState === 'downloading'}
            className="group relative w-full py-3.5 px-4 sm:px-5 rounded-2xl bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-black font-black text-sm tracking-wider uppercase transition-all duration-200 cursor-pointer flex items-center justify-between gap-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.42),0_10px_28px_rgba(16,185,129,0.22)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_12px_32px_rgba(0,255,204,0.3)] active:scale-[0.98] border border-emerald-300/60"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-black/15 flex items-center justify-center text-black shrink-0">
                {downloadState === 'downloading' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : downloadState === 'completed' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-950" />
                ) : (
                  <Download className="w-4 h-4 group-hover:-translate-y-0.5 transition-transform" />
                )}
              </div>
              <div className="flex flex-col text-left min-w-0 flex-1">
                <span className="font-extrabold text-xs sm:text-sm tracking-wider text-black whitespace-nowrap">
                  {downloadState === 'downloading' 
                    ? 'Starting Download...' 
                    : downloadState === 'completed' 
                      ? 'Download Initiated!' 
                      : 'Download APK File'}
                </span>
                <span className="text-[9px] sm:text-[9.5px] font-mono font-bold text-emerald-950/85 tracking-tight normal-case whitespace-nowrap truncate">
                  {apkFileName} • {apkFileSize}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 bg-black/15 px-2 py-0.5 rounded-md text-[9px] font-mono font-bold text-emerald-950 uppercase tracking-wider shrink-0 whitespace-nowrap">
              <Smartphone className="w-3 h-3 shrink-0" />
              <span>Android</span>
            </div>
          </button>

          {/* Installation Instructions Accordion (Collapsed by Default) */}
          <InstallInstructionsAccordion />

          {/* Web Portal Launch Action */}
          {onEnterApp && (
            <button
              type="button"
              onClick={onEnterApp}
              className="w-full py-3 px-5 rounded-2xl bg-zinc-950/90 hover:bg-emerald-950/35 text-zinc-100 hover:text-white font-bold text-xs tracking-widest uppercase transition-all duration-150 cursor-pointer flex items-center justify-center gap-2 border border-emerald-500/45 hover:border-emerald-400/80 active:scale-[0.98]"
            >
              <Globe className="w-4 h-4 text-emerald-400" />
              <span>Launch Web Application</span>
              <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
            </button>
          )}

        </motion.div>
      </main>

      {/* Minimal Monochrome Footer */}
      <footer className="w-full max-w-md mx-auto pt-4 flex flex-col items-center gap-1.5 text-[10px] text-zinc-600 font-mono text-center z-10">
        <div className="flex items-center gap-1.5 text-[8.5px] uppercase tracking-widest text-zinc-400">
          <ShieldCheck className="w-2.5 h-2.5 text-emerald-400/90 shrink-0" />
          <span>256-BIT ENCRYPTED • SECURE AUTH</span>
        </div>
        <p className="text-zinc-600 tracking-wider">
          © {new Date().getFullYear()} NEXUS CORE SYSTEMS • ALL RIGHTS RESERVED
        </p>
      </footer>
    </div>
  );
};

export default LandingView;
