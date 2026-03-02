/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, Modality } from "@google/genai";
import { 
  Upload, 
  BookOpen, 
  Volume2, 
  VolumeX, 
  Loader2, 
  RefreshCw, 
  Image as ImageIcon,
  ChevronRight,
  Sparkles,
  Copy,
  Check,
  Type,
  Languages,
  User,
  Download,
  Mic2,
  Heart,
  Ghost,
  Activity,
  Globe,
  Waves
} from 'lucide-react';

import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import lamejs from 'lamejs';
// @ts-ignore
import MPEGMode from 'lamejs/src/js/MPEGMode.js';
// @ts-ignore
import Lame from 'lamejs/src/js/Lame.js';
// @ts-ignore
import BitStream from 'lamejs/src/js/BitStream.js';
// @ts-ignore
import common from 'lamejs/src/js/common.js';

// Fix for lamejs internal global dependencies
// lamejs often has a weird export structure in ESM environments and relies on globals
if (typeof window !== 'undefined') {
  const g = window as any;
  const getMod = (m: any) => (m && m.default) ? m.default : m;
  
  const realMPEGMode = getMod(MPEGMode);
  const realLame = getMod(Lame);
  const realBitStream = getMod(BitStream);
  const realCommon = getMod(common);

  if (realMPEGMode) {
    g.MPEGMode = realMPEGMode;
    g._MPEGMode = realMPEGMode;
  }
  
  if (realLame) {
    g.Lame = realLame;
    g._Lame = realLame;
  }
  
  if (realBitStream) {
    g.BitStream = realBitStream;
    g._BitStream = realBitStream;
  }
  
  if (realCommon) {
    Object.keys(realCommon).forEach(key => {
      g[key] = realCommon[key];
      if (!key.startsWith('_')) {
        g['_' + key] = realCommon[key];
      }
    });
    if (realCommon.VbrMode) {
      g.VbrMode = realCommon.VbrMode;
      g._VbrMode = realCommon.VbrMode;
    }
  }
}

// Utility for tailwind classes
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Helper to convert AudioBuffer to MP3 Blob
async function encodeToMp3(buffer: AudioBuffer): Promise<Blob> {
  const channels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  
  const l = (lamejs as any).default || (lamejs as any);
  const mp3encoder = new l.Mp3Encoder(channels, sampleRate, 128);
  const mp3Data: any[] = [];

  const left = buffer.getChannelData(0);
  const right = channels > 1 ? buffer.getChannelData(1) : null;

  // Convert float32 to int16
  const leftInt16 = new Int16Array(left.length);
  for (let i = 0; i < left.length; i++) {
    const s = Math.max(-1, Math.min(1, left[i]));
    leftInt16[i] = s < 0 ? s * 32768 : s * 32767;
  }

  let rightInt16: Int16Array | null = null;
  if (right) {
    rightInt16 = new Int16Array(right.length);
    for (let i = 0; i < right.length; i++) {
      const s = Math.max(-1, Math.min(1, right[i]));
      rightInt16[i] = s < 0 ? s * 32768 : s * 32767;
    }
  }

  const sampleBlockSize = 1152;
  for (let i = 0; i < leftInt16.length; i += sampleBlockSize) {
    const leftChunk = leftInt16.subarray(i, i + sampleBlockSize);
    let mp3buf;
    if (rightInt16) {
      const rightChunk = rightInt16.subarray(i, i + sampleBlockSize);
      mp3buf = mp3encoder.encodeBuffer(leftChunk, rightChunk);
    } else {
      mp3buf = mp3encoder.encodeBuffer(leftChunk);
    }
    if (mp3buf.length > 0) {
      mp3Data.push(new Int8Array(mp3buf));
    }
  }

  const mp3buf = mp3encoder.flush();
  if (mp3buf.length > 0) {
    mp3Data.push(new Int8Array(mp3buf));
  }

  return new Blob(mp3Data, { type: 'audio/mp3' });
}

const ControlSelect = ({ label, icon: Icon, value, options, onChange, className }: any) => (
  <div className={cn("space-y-2", className)}>
    <label className="flex items-center gap-2 font-sans text-[10px] uppercase tracking-widest font-bold opacity-50">
      <Icon size={12} /> {label}
    </label>
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-white border border-black/10 rounded-xl px-4 py-3 font-sans text-xs font-bold uppercase tracking-widest focus:outline-none focus:ring-2 focus:ring-black/5 focus:border-black transition-all appearance-none cursor-pointer pr-10"
      >
        {options.map((opt: any) => (
          <option key={typeof opt === 'string' ? opt : opt.name} value={typeof opt === 'string' ? opt : opt.name}>
            {typeof opt === 'string' ? opt : opt.label}
          </option>
        ))}
      </select>
      <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none opacity-30">
        <ChevronRight size={14} className="rotate-90" />
      </div>
    </div>
  </div>
);

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export default function App() {
  const [image, setImage] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string | null>(null);
  const [story, setStory] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'ghostwriter' | 'custom'>('ghostwriter');
  const [customText, setCustomText] = useState('');
  const [selectedVoice, setSelectedVoice] = useState('Kore');
  const [selectedStyle, setSelectedStyle] = useState('Natural');
  const [selectedPacing, setSelectedPacing] = useState('Conversational');
  const [selectedAccent, setSelectedAccent] = useState('None');
  const [selectedTexture, setSelectedTexture] = useState('None');
  const [selectedCharacter, setSelectedCharacter] = useState('None');
  const [selectedLanguage, setSelectedLanguage] = useState('English');
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [customAudioBuffer, setCustomAudioBuffer] = useState<AudioBuffer | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [customAudioBlob, setCustomAudioBlob] = useState<Blob | null>(null);

  const audioContextRef = useRef<AudioContext | null>(null);
  const audioBufferSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stopPlayback = () => {
    if (audioBufferSourceRef.current) {
      try {
        audioBufferSourceRef.current.stop();
      } catch (e) {
        // Ignore if already stopped
      }
      audioBufferSourceRef.current = null;
    }
    setIsSpeaking(false);
  };

  const copyToClipboard = () => {
    if (story) {
      navigator.clipboard.writeText(story);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        setImage(base64);
        setMimeType(file.type);
        setStory(null);
        setAudioBuffer(null);
        setCustomAudioBuffer(null);
        setError(null);
      };
      reader.readAsDataURL(file);
    }
  };

  const generateStory = async () => {
    if (!image || !mimeType) return;

    setIsGenerating(true);
    setError(null);
    setStory(null);
    setAudioBuffer(null);
    setCustomAudioBuffer(null);

    try {
      const base64Data = image.split(',')[1];
      const response = await ai.models.generateContent({
        model: "gemini-3.1-pro-preview",
        contents: {
          parts: [
            {
              inlineData: {
                data: base64Data,
                mimeType: mimeType,
              },
            },
            {
              text: "Analyze the mood, setting, and characters in this image. Then, ghostwrite a compelling, atmospheric opening paragraph (about 100-150 words) for a story set in this world. Focus on sensory details and establishing a unique voice. Return ONLY the story paragraph.",
            },
          ],
        },
      });

      const generatedText = response.text;
      if (generatedText) {
        setStory(generatedText);
      } else {
        throw new Error("Failed to generate story content.");
      }
    } catch (err) {
      console.error("Error generating story:", err);
      setError("The muse is silent. Please try another image or check your connection.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleVoiceChange = (voiceName: string) => {
    setSelectedVoice(voiceName);
    resetAudio();
  };

  const handleStyleChange = (style: string) => {
    setSelectedStyle(style);
    resetAudio();
  };

  const handlePacingChange = (pacing: string) => {
    setSelectedPacing(pacing);
    resetAudio();
  };

  const handleAccentChange = (accent: string) => {
    setSelectedAccent(accent);
    resetAudio();
  };

  const handleTextureChange = (texture: string) => {
    setSelectedTexture(texture);
    resetAudio();
  };

  const handleCharacterChange = (character: string) => {
    setSelectedCharacter(character);
    resetAudio();
  };

  const handleLanguageChange = (lang: string) => {
    setSelectedLanguage(lang);
    resetAudio();
  };

  const resetAudio = () => {
    setAudioBuffer(null);
    setCustomAudioBuffer(null);
    setAudioBlob(null);
    setCustomAudioBlob(null);
    if (isSpeaking) stopPlayback();
  };

  const downloadAudio = (isCustom: boolean = false) => {
    const blob = isCustom ? customAudioBlob : audioBlob;
    if (!blob) return;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isCustom ? `narration-custom.mp3` : `narration-ghostwriter.mp3`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const readAloud = async (textToRead?: string, isCustom: boolean = false) => {
    const text = textToRead || story;
    if (!text) return;

    if (isSpeaking) {
      stopPlayback();
      return;
    }

    const currentBuffer = isCustom ? customAudioBuffer : audioBuffer;

    if (currentBuffer) {
      playBuffer(currentBuffer);
      return;
    }

    setIsAudioLoading(true);
    try {
      const styleInstruction = selectedStyle === 'Natural' 
        ? "in a natural, clear, and balanced voice" 
        : selectedStyle === 'Dramatic' 
        ? "with a deep, theatrical, and highly emotional tone, emphasizing key words" 
        : selectedStyle === 'Calm' 
        ? "in a very calm, soothing, and gentle whisper-like voice with soft breathiness" 
        : selectedStyle === 'Energetic' 
        ? "with high energy, excitement, and a bright, punchy delivery" 
        : selectedStyle === 'Whisper'
        ? "in a soft, intimate, and secretive whisper"
        : selectedStyle === 'Inspirational'
        ? "with a powerful, uplifting, and motivational tone that builds in intensity"
        : selectedStyle === 'Authoritative'
        ? "in a firm, commanding, and authoritative tone that demands attention and respect"
        : selectedStyle === 'Somber'
        ? "in a low, heavy, and melancholic voice with long pauses for reflection"
        : selectedStyle === 'Sarcastic'
        ? "with a dry, witty, and slightly mocking tone, using ironic emphasis"
        : "with a terrified, shaky, and breathless voice as if being chased";

      const pacingInstruction = selectedPacing === 'Slow & Deliberate'
        ? "at a very slow, measured, and careful pace"
        : selectedPacing === 'Conversational'
        ? "at a natural, conversational speed with normal human-like pauses"
        : "at a rapid-fire, urgent, and fast-paced speed";

      const accentInstruction = selectedAccent === 'None'
        ? ""
        : `with a subtle ${selectedAccent} accent`;

      const textureInstruction = selectedTexture === 'None'
        ? ""
        : selectedTexture === 'Raspy'
        ? "with a slightly raspy, textured, and aged quality"
        : selectedTexture === 'Silky'
        ? "with a silky smooth, melodic, and polished quality"
        : selectedTexture === 'Booming'
        ? "with a deep, booming, and resonant authority"
        : "with a breathless, airy, and intimate texture";

      const charInstruction = selectedCharacter === 'None'
        ? ""
        : selectedCharacter === 'Wizard'
        ? "performing as an ancient, wise, and slightly raspy wizard"
        : selectedCharacter === 'Detective'
        ? "performing as a gritty, cynical, and smooth-talking 1940s noir detective"
        : selectedCharacter === 'Explorer'
        ? "performing as a brave, adventurous, and futuristic space explorer"
        : selectedCharacter === 'Sigma Coach'
        ? "performing as a stoic, authoritative, and highly realistic sigma male personality development coach. Use a deep, resonant, and calm voice that commands respect and provides cold, hard truths for self-improvement."
        : "performing as a joyful, innocent, and high-pitched cheerful child";

      const prompt = isCustom 
        ? `Read the following text ${styleInstruction} ${pacingInstruction} ${accentInstruction} ${textureInstruction} ${charInstruction} in ${selectedLanguage}: ${text}. Include natural human-like breaths and realistic pauses.`
        : `Read this story opening ${styleInstruction} ${pacingInstruction} ${accentInstruction} ${textureInstruction} ${charInstruction}: ${text}. Include natural human-like breaths and realistic pauses.`;

      console.log("TTS Prompt:", prompt);
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-preview-tts",
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: selectedVoice },
            },
          },
        },
      });

      console.log("TTS Response:", response);
      const candidate = response.candidates?.[0];
      let base64Audio = "";
      let mimeType = "audio/wav";

      if (candidate?.content?.parts) {
        for (const part of candidate.content.parts) {
          if (part.inlineData?.data) {
            base64Audio = part.inlineData.data;
            mimeType = part.inlineData.mimeType || 'audio/wav';
            break;
          }
        }
      }

      if (base64Audio) {
        const binaryString = atob(base64Audio);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        if (!audioContextRef.current) {
          audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
        }
        const ctx = audioContextRef.current;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        let decodedBuffer: AudioBuffer;

        if (mimeType.includes('pcm')) {
          const pcmData = new Int16Array(bytes.buffer);
          decodedBuffer = ctx.createBuffer(1, pcmData.length, 24000);
          const channelData = decodedBuffer.getChannelData(0);
          for (let i = 0; i < pcmData.length; i++) {
            channelData[i] = pcmData[i] / 32768.0;
          }
        } else {
          decodedBuffer = await ctx.decodeAudioData(bytes.buffer);
        }

        if (isCustom) {
          setCustomAudioBuffer(decodedBuffer);
          const mp3Blob = await encodeToMp3(decodedBuffer);
          setCustomAudioBlob(mp3Blob);
        } else {
          setAudioBuffer(decodedBuffer);
          const mp3Blob = await encodeToMp3(decodedBuffer);
          setAudioBlob(mp3Blob);
        }
        playBuffer(decodedBuffer);
      } else {
        const textPart = candidate?.content?.parts?.find(p => p.text)?.text;
        throw new Error(textPart ? `Model returned text instead of audio: ${textPart}` : "No audio data received from the model.");
      }
    } catch (err) {
      console.error("Playback failed:", err);
    } finally {
      setIsAudioLoading(false);
    }
  };

  const playBuffer = async (buffer: AudioBuffer) => {
    if (!audioContextRef.current) return;
    const ctx = audioContextRef.current;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => setIsSpeaking(false);
    source.start(0);
    audioBufferSourceRef.current = source;
    setIsSpeaking(true);
  };

  useEffect(() => {
    return () => {
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#fcfaf7] text-[#1a1a1a] font-serif selection:bg-[#e6dfd5]">
      {/* Header */}
      <header className="border-b border-black/5 px-6 py-8 md:px-12 flex justify-between items-center bg-white/50 backdrop-blur-sm sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-black rounded-full flex items-center justify-center text-white">
            <BookOpen size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight font-sans uppercase">Ghostwriter AI</h1>
            <p className="text-[10px] font-sans uppercase tracking-[0.2em] opacity-50">Visual Storytelling Engine</p>
          </div>
        </div>
        <div className="hidden md:flex gap-8 text-xs font-sans uppercase tracking-widest font-semibold opacity-60">
          <a href="#" className="hover:opacity-100 transition-opacity">Archive</a>
          <a href="#" className="hover:opacity-100 transition-opacity">About</a>
          <a href="#" className="hover:opacity-100 transition-opacity">Contact</a>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-12 md:py-20">
        {/* Tab Switcher */}
        <div className="flex justify-center mb-16">
          <div className="bg-black/5 p-1 rounded-2xl flex gap-1">
            <button
              onClick={() => setActiveTab('ghostwriter')}
              className={cn(
                "px-8 py-3 rounded-xl font-sans text-xs font-bold uppercase tracking-widest transition-all",
                activeTab === 'ghostwriter' ? "bg-white shadow-sm text-black" : "text-black/40 hover:text-black/60"
              )}
            >
              Ghostwriter
            </button>
            <button
              onClick={() => setActiveTab('custom')}
              className={cn(
                "px-8 py-3 rounded-xl font-sans text-xs font-bold uppercase tracking-widest transition-all",
                activeTab === 'custom' ? "bg-white shadow-sm text-black" : "text-black/40 hover:text-black/60"
              )}
            >
              Custom TTS
            </button>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {activeTab === 'ghostwriter' ? (
            <motion.div
              key="ghostwriter-tab"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="grid md:grid-cols-2 gap-12 items-start"
            >
              {/* Left Column: Image Area */}
              <section className="space-y-8">
                <div className="relative group">
                  <AnimatePresence mode="wait">
                    {!image ? (
                      <motion.div
                        key="upload-placeholder"
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        onClick={() => fileInputRef.current?.click()}
                        className="aspect-[3/4] border-2 border-dashed border-black/10 rounded-3xl flex flex-col items-center justify-center gap-4 cursor-pointer hover:border-black/30 hover:bg-black/[0.02] transition-all group"
                      >
                        <div className="w-16 h-16 rounded-full bg-black/5 flex items-center justify-center group-hover:scale-110 transition-transform">
                          <Upload className="opacity-40" />
                        </div>
                        <div className="text-center px-8">
                          <p className="font-sans font-semibold uppercase text-xs tracking-widest mb-2">Upload an Image</p>
                          <p className="text-sm opacity-50 italic">The spark for your next story begins here.</p>
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="image-preview"
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="relative aspect-[3/4] rounded-3xl overflow-hidden shadow-2xl shadow-black/10"
                      >
                        <img 
                          src={image} 
                          alt="Story inspiration" 
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-8">
                          <button 
                            onClick={() => fileInputRef.current?.click()}
                            className="bg-white/90 backdrop-blur text-black px-4 py-2 rounded-full font-sans text-xs font-bold uppercase tracking-widest flex items-center gap-2 hover:bg-white transition-colors"
                          >
                            <RefreshCw size={14} /> Change Image
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    onChange={handleImageUpload} 
                    accept="image/*" 
                    className="hidden" 
                  />
                </div>

                {image && !story && !isGenerating && (
                  <motion.button
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    onClick={generateStory}
                    className="w-full bg-black text-white py-6 rounded-2xl font-sans font-bold uppercase tracking-[0.2em] flex items-center justify-center gap-3 hover:bg-black/90 transition-all active:scale-[0.98]"
                  >
                    Begin Writing <ChevronRight size={18} />
                  </motion.button>
                )}

                {isGenerating && (
                  <div className="flex flex-col items-center gap-4 py-8">
                    <Loader2 className="animate-spin opacity-40" size={32} />
                    <p className="font-sans text-xs uppercase tracking-widest opacity-50 animate-pulse">Consulting the muse...</p>
                  </div>
                )}
              </section>

              {/* Right Column: Story Area */}
              <section className="md:sticky md:top-32">
                <AnimatePresence mode="wait">
                  {story ? (
                    <motion.div
                      key="story-content"
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      className="space-y-12"
                    >
                      <div className="space-y-4">
                        <div className="flex items-center gap-2 text-[#8b7e6a]">
                          <Sparkles size={16} />
                          <span className="font-sans text-[10px] uppercase tracking-[0.3em] font-bold">Opening Passage</span>
                        </div>
                        <div className="prose prose-stone prose-lg max-w-none">
                          <div className="text-2xl md:text-3xl leading-relaxed text-[#2c2c2c] first-letter:text-6xl first-letter:font-bold first-letter:mr-3 first-letter:float-left first-letter:mt-2">
                            <Markdown>{story}</Markdown>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-4 pt-8 border-t border-black/5">
                        {/* Voice Selection in Ghostwriter Tab */}
                        <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                          <ControlSelect 
                            label="Narrator" 
                            icon={User} 
                            value={selectedVoice} 
                            options={[
                              { name: 'Kore', label: 'Kore (Professional)' },
                              { name: 'Puck', label: 'Puck (Calm)' },
                              { name: 'Charon', label: 'Charon (Authoritative)' },
                              { name: 'Fenrir', label: 'Fenrir (Deep/Sigma)' },
                              { name: 'Zephyr', label: 'Zephyr (Smooth)' },
                            ]} 
                            onChange={handleVoiceChange} 
                          />

                          <ControlSelect 
                            label="Tone & Emotion" 
                            icon={Heart} 
                            value={selectedStyle} 
                            options={['Natural', 'Dramatic', 'Calm', 'Energetic', 'Whisper', 'Inspirational', 'Authoritative', 'Somber', 'Sarcastic', 'Terrified']} 
                            onChange={handleStyleChange} 
                          />

                          <ControlSelect 
                            label="Regional Accent" 
                            icon={Globe} 
                            value={selectedAccent} 
                            options={['None', 'British', 'American', 'Australian', 'Indian', 'French']} 
                            onChange={handleAccentChange} 
                          />

                          <ControlSelect 
                            label="Voice Texture" 
                            icon={Waves} 
                            value={selectedTexture} 
                            options={['None', 'Raspy', 'Silky', 'Booming', 'Breathless']} 
                            onChange={handleTextureChange} 
                          />

                          <ControlSelect 
                            label="Character Persona" 
                            icon={Ghost} 
                            value={selectedCharacter} 
                            options={['None', 'Wizard', 'Detective', 'Explorer', 'Child', 'Sigma Coach']} 
                            onChange={handleCharacterChange} 
                          />

                          <ControlSelect 
                            label="Speech Pacing" 
                            icon={Activity} 
                            value={selectedPacing} 
                            options={['Slow & Deliberate', 'Conversational', 'Rapid Fire']} 
                            onChange={handlePacingChange} 
                          />
                        </div>

                        <button
                          onClick={() => readAloud()}
                          disabled={isAudioLoading}
                          className={cn(
                            "px-6 py-3 rounded-full font-sans text-xs font-bold uppercase tracking-widest flex items-center gap-3 transition-all",
                            isSpeaking || isAudioLoading
                              ? "bg-[#e6dfd5] text-black" 
                              : "bg-black text-white hover:bg-black/80"
                          )}
                        >
                          {isAudioLoading ? (
                            <>
                              <Loader2 className="animate-spin" size={16} /> Loading...
                            </>
                          ) : isSpeaking ? (
                            <>
                              <VolumeX size={16} /> Stop Narration
                            </>
                          ) : (
                            <>
                              <Volume2 size={16} /> Read Aloud
                            </>
                          )}
                        </button>

                        <button
                          onClick={copyToClipboard}
                          className="px-6 py-3 rounded-full border border-black/10 font-sans text-xs font-bold uppercase tracking-widest flex items-center gap-3 hover:bg-black/5 transition-all"
                        >
                          {copied ? (
                            <>
                              <Check size={16} className="text-green-600" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy size={16} /> Copy Text
                            </>
                          )}
                        </button>

                        {audioBlob && (
                          <button
                            onClick={() => downloadAudio(false)}
                            className="px-6 py-3 rounded-full border border-black/10 font-sans text-xs font-bold uppercase tracking-widest flex items-center gap-3 hover:bg-black/5 transition-all"
                          >
                            <Download size={16} /> Download
                          </button>
                        )}
                        
                        <button
                          onClick={generateStory}
                          className="px-6 py-3 rounded-full border border-black/10 font-sans text-xs font-bold uppercase tracking-widest flex items-center gap-3 hover:bg-black/5 transition-all"
                        >
                          <RefreshCw size={16} /> Rewrite
                        </button>
                      </div>
                    </motion.div>
                  ) : !isGenerating && (
                    <motion.div
                      key="story-placeholder"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 0.4 }}
                      className="h-[400px] flex flex-col items-center justify-center text-center space-y-4"
                    >
                      <ImageIcon size={48} strokeWidth={1} />
                      <div className="max-w-[280px]">
                        <p className="font-sans text-xs uppercase tracking-widest font-bold mb-2">Awaiting Inspiration</p>
                        <p className="text-sm italic">Upload an image to see the story hidden within its shadows and light.</p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {error && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-8 p-4 bg-red-50 border border-red-100 rounded-xl text-red-600 text-sm font-sans"
                  >
                    {error}
                  </motion.div>
                )}
              </section>
            </motion.div>
          ) : (
            <motion.div
              key="custom-tts-tab"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="max-w-3xl mx-auto space-y-12"
            >
              {/* Controls */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <ControlSelect 
                  label="Select Voice" 
                  icon={User} 
                  value={selectedVoice} 
                  options={[
                    { name: 'Kore', label: 'Kore (Professional)' },
                    { name: 'Puck', label: 'Puck (Calm)' },
                    { name: 'Charon', label: 'Charon (Authoritative)' },
                    { name: 'Fenrir', label: 'Fenrir (Deep/Sigma)' },
                    { name: 'Zephyr', label: 'Zephyr (Smooth)' },
                  ]} 
                  onChange={handleVoiceChange} 
                />

                <ControlSelect 
                  label="Tone & Emotion" 
                  icon={Heart} 
                  value={selectedStyle} 
                  options={['Natural', 'Dramatic', 'Calm', 'Energetic', 'Whisper', 'Inspirational', 'Authoritative', 'Somber', 'Sarcastic', 'Terrified']} 
                  onChange={handleStyleChange} 
                />

                <ControlSelect 
                  label="Regional Accent" 
                  icon={Globe} 
                  value={selectedAccent} 
                  options={['None', 'British', 'American', 'Australian', 'Indian', 'French']} 
                  onChange={handleAccentChange} 
                />

                <ControlSelect 
                  label="Voice Texture" 
                  icon={Waves} 
                  value={selectedTexture} 
                  options={['None', 'Raspy', 'Silky', 'Booming', 'Breathless']} 
                  onChange={handleTextureChange} 
                />

                <ControlSelect 
                  label="Speech Pacing" 
                  icon={Activity} 
                  value={selectedPacing} 
                  options={['Slow & Deliberate', 'Conversational', 'Rapid Fire']} 
                  onChange={handlePacingChange} 
                />

                <ControlSelect 
                  label="Character Persona" 
                  icon={Ghost} 
                  value={selectedCharacter} 
                  options={['None', 'Wizard', 'Detective', 'Explorer', 'Child', 'Sigma Coach']} 
                  onChange={handleCharacterChange} 
                />

                <ControlSelect 
                  label="Language" 
                  icon={Languages} 
                  value={selectedLanguage} 
                  options={['English', 'Spanish', 'French', 'German', 'Italian', 'Japanese', 'Chinese', 'Hindi', 'Portuguese']} 
                  onChange={handleLanguageChange} 
                />
              </div>

              {/* Text Area */}
              <div className="space-y-4">
                <label className="flex items-center gap-2 font-sans text-[10px] uppercase tracking-widest font-bold opacity-50">
                  <Type size={14} /> Paste Text
                </label>
                <textarea
                  value={customText}
                  onChange={(e) => {
                    setCustomText(e.target.value);
                    setCustomAudioBuffer(null);
                  }}
                  placeholder="Type or paste your text here..."
                  className="w-full h-64 p-8 rounded-3xl border border-black/10 bg-white/50 focus:bg-white focus:outline-none focus:border-black/20 transition-all font-serif text-xl leading-relaxed resize-none"
                />
              </div>

              {/* Action */}
              <div className="flex flex-col items-center gap-4">
                <button
                  onClick={() => readAloud(customText, true)}
                  disabled={!customText || isAudioLoading}
                  className={cn(
                    "px-12 py-6 rounded-2xl font-sans font-bold uppercase tracking-[0.2em] flex items-center gap-4 transition-all active:scale-[0.98]",
                    isSpeaking || isAudioLoading
                      ? "bg-[#e6dfd5] text-black" 
                      : "bg-black text-white hover:bg-black/90 disabled:opacity-20 disabled:pointer-events-none"
                  )}
                >
                  {isAudioLoading ? (
                    <>
                      <Loader2 className="animate-spin" size={20} /> Generating Audio...
                    </>
                  ) : isSpeaking ? (
                    <>
                      <VolumeX size={20} /> Stop Playback
                    </>
                  ) : (
                    <>
                      <Volume2 size={20} /> Speak Text
                    </>
                  )}
                </button>

                {customAudioBlob && (
                  <button
                    onClick={() => downloadAudio(true)}
                    className="px-8 py-3 rounded-xl border border-black/10 font-sans text-xs font-bold uppercase tracking-widest flex items-center gap-3 hover:bg-black/5 transition-all"
                  >
                    <Download size={16} /> Download Audio File
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer Decoration */}
      <footer className="mt-20 border-t border-black/5 py-12 px-6 md:px-12 opacity-30">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row justify-between items-center gap-8">
          <p className="font-sans text-[10px] uppercase tracking-widest">© 2026 Ghostwriter AI • Powered by Gemini</p>
          <div className="flex gap-6">
            <div className="w-1 h-1 bg-black rounded-full"></div>
            <div className="w-1 h-1 bg-black rounded-full"></div>
            <div className="w-1 h-1 bg-black rounded-full"></div>
          </div>
        </div>
      </footer>
    </div>
  );
}
