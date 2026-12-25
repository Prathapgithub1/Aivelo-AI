import type { VoicePresetId } from '@aivelo/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { webEnv } from '@/lib/env';

export function useVoicePreview() {
  const [playingPresetId, setPlayingPresetId] = useState<VoicePresetId | null>(null);
  const [loadingPresetId, setLoadingPresetId] = useState<VoicePresetId | null>(null);
  const [sampleNotice, setSampleNotice] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingPresetId(null);
    setLoadingPresetId(null);
  }, []);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const toggleSample = useCallback(
    (presetId: VoicePresetId, previewAvailable: boolean) => {
      if (!previewAvailable) {
        stopPreview();
        setSampleNotice(
          'Voice preview sample is not configured yet. Add DEEPGRAM_API_KEY in .env to enable live previews.',
        );
        return;
      }
      setSampleNotice(null);

      // Clicking the currently active (playing or loading) narrator stops playback.
      if ((playingPresetId === presetId || loadingPresetId === presetId) && audioRef.current) {
        stopPreview();
        return;
      }

      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }

      const baseUrl = webEnv.PARCEL_API_URL.replace(/\/+$/, '');
      // Set crossOrigin BEFORE assigning src so credentialed cookies are always included on the fetch.
      const audio = new Audio();
      audio.crossOrigin = 'use-credentials';

      audio.onplaying = () => {
        if (audioRef.current === audio) {
          setLoadingPresetId(null);
          setPlayingPresetId(presetId);
        }
      };
      audio.onended = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setLoadingPresetId(null);
          setPlayingPresetId(null);
        }
      };
      audio.onerror = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setLoadingPresetId(null);
          setPlayingPresetId(null);
          setSampleNotice('Could not play voice preview sample right now. Please try again.');
        }
      };

      audio.src = `${baseUrl}/voice-presets/${encodeURIComponent(presetId)}/preview`;
      audioRef.current = audio;
      setPlayingPresetId(null);
      setLoadingPresetId(presetId);

      void audio
        .play()
        .then(() => {
          if (audioRef.current === audio) {
            setLoadingPresetId(null);
            setPlayingPresetId(presetId);
          }
        })
        .catch(() => {
          if (audioRef.current === audio) {
            audioRef.current = null;
            setLoadingPresetId(null);
            setPlayingPresetId(null);
            setSampleNotice('Could not play voice preview sample right now.');
          }
        });
    },
    [loadingPresetId, playingPresetId, stopPreview],
  );

  return {
    playingPresetId,
    loadingPresetId,
    sampleNotice,
    setSampleNotice,
    toggleSample,
    stopPreview,
  };
}
