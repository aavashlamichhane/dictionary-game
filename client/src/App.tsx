import React, { useState, useEffect } from 'react';
import { useSocket } from './hooks/useSocket.js';
import { useTheme } from './hooks/useTheme.js';
import { Home } from './pages/Home.js';
import { OnlineGame } from './pages/OnlineGame.js';
import { PassAndPlay } from './pages/PassAndPlay.js';
import { RulesModal } from './components/RulesModal.js';
import { Header } from './components/Header.js';
import type { PlayerCardProfile } from './components/PlayerCardEditor.js';

export function App() {
  const [view, setView] = useState<'home' | 'online' | 'pass_and_play'>('home');
  const [isRulesOpen, setIsRulesOpen] = useState(false);
  const [urlRoomCode, setUrlRoomCode] = useState('');

  const socketHook = useSocket();
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      setUrlRoomCode(roomParam.toUpperCase());
    }
  }, []);

  useEffect(() => {
    if (socketHook.room && (socketHook.currentPlayer || socketHook.currentSpectator) && view === 'home') {
      setView('online');
    }
  }, [socketHook.room, socketHook.currentPlayer, socketHook.currentSpectator, view]);

  // Return cleanly to Home if kicked or room closed
  useEffect(() => {
    if (view === 'online' && !socketHook.room && socketHook.error) {
      setView('home');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [view, socketHook.room, socketHook.error]);

  const handleCreateRoom = async (profile: PlayerCardProfile) => {
    try {
      await socketHook.createRoom(profile.name, profile.avatar, profile.color, {
        title: profile.title,
        cardPattern: profile.cardPattern,
        avatarFrame: profile.avatarFrame
      });
      setView('online');
    } catch {
      // Error surfaced via socketHook.error
    }
  };

  const handleJoinRoom = async (code: string, profile: PlayerCardProfile, asSpectator = false) => {
    try {
      await socketHook.joinRoom(code, profile.name, profile.avatar, profile.color, {
        title: profile.title,
        cardPattern: profile.cardPattern,
        avatarFrame: profile.avatarFrame,
        asSpectator
      });
      setView('online');
    } catch {
      // Error surfaced via socketHook.error
    }
  };

  const handleLeaveOnline = () => {
    socketHook.leaveRoom();
    setView('home');
    window.history.replaceState({}, document.title, window.location.pathname);
  };

  return (
    <div className="min-h-screen min-h-[100dvh] flex flex-col bg-board text-ink font-sans selection:bg-teal selection:text-onaccent relative overflow-x-clip">
      {/* Pre-softened ambient radial light field (zero live GPU Gaussian blur overhead) */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <div
          className="absolute -top-40 -left-40 w-[680px] h-[680px] rounded-full opacity-40 dark:opacity-30"
          style={{
            background:
              'radial-gradient(circle, rgba(30,138,154,0.48) 0%, rgba(30,138,154,0.16) 38%, transparent 70%)'
          }}
        />
        <div
          className="absolute top-1/4 -right-44 w-[700px] h-[700px] rounded-full opacity-35 dark:opacity-25"
          style={{
            background:
              'radial-gradient(circle, rgba(196,138,38,0.42) 0%, rgba(196,138,38,0.14) 38%, transparent 70%)'
          }}
        />
        <div
          className="absolute -bottom-48 left-1/4 w-[660px] h-[660px] rounded-full opacity-35 dark:opacity-25"
          style={{
            background:
              'radial-gradient(circle, rgba(66,142,84,0.42) 0%, rgba(66,142,84,0.14) 38%, transparent 70%)'
          }}
        />
      </div>

      <div className="relative z-10 flex-1 flex flex-col">
        {view === 'home' && (
          <>
            <Header
              isConnected={socketHook.isConnected}
              onOpenRules={() => setIsRulesOpen(true)}
              theme={theme}
              onToggleTheme={toggleTheme}
            />
            <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 flex items-center">
              <Home
                onCreateRoom={handleCreateRoom}
                onJoinRoom={handleJoinRoom}
                onStartPassAndPlay={() => setView('pass_and_play')}
                onOpenRules={() => setIsRulesOpen(true)}
                initialRoomCode={urlRoomCode}
                serverError={socketHook.error}
              />
            </main>
          </>
        )}

        {view === 'online' && (
          <OnlineGame
            socketHook={socketHook}
            onLeave={handleLeaveOnline}
            onOpenRules={() => setIsRulesOpen(true)}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        )}

        {view === 'pass_and_play' && (
          <PassAndPlay
            onBackToHome={() => setView('home')}
            onOpenRules={() => setIsRulesOpen(true)}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        )}
      </div>

      <RulesModal isOpen={isRulesOpen} onClose={() => setIsRulesOpen(false)} />
    </div>
  );
}

export default App;
