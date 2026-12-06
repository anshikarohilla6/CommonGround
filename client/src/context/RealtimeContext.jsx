import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { API_ORIGIN } from '../lib/api.js';

const RealtimeContext = createContext({
  socket: null,
  connected: false,
  connectionError: '',
  presence: {}
});

export function RealtimeProvider({ token, children }) {
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  const [presence, setPresence] = useState({});

  useEffect(() => {
    if (!token) {
      setSocket(null);
      setConnected(false);
      setConnectionError('');
      setPresence({});
      return undefined;
    }

    setConnected(false);
    setConnectionError('');
    setPresence({});
    const connection = io(API_ORIGIN, { auth: { token } });
    const handleConnect = () => {
      setConnected(true);
      setConnectionError('');
    };
    const handleDisconnect = () => setConnected(false);
    const handleConnectError = error => {
      setConnected(false);
      setConnectionError(error.message || 'Live connection unavailable.');
    };
    const handlePresence = update => {
      if (!update?.userId) return;
      setPresence(current => ({
        ...current,
        [update.userId]: {
          isOnline: Boolean(update.isOnline),
          lastActiveAt: update.lastActiveAt || null
        }
      }));
    };

    connection.on('connect', handleConnect);
    connection.on('disconnect', handleDisconnect);
    connection.on('connect_error', handleConnectError);
    connection.on('presence:update', handlePresence);
    setSocket(connection);
    return () => {
      connection.disconnect();
    };
  }, [token]);

  const value = useMemo(() => ({
    socket,
    connected,
    connectionError,
    presence
  }), [socket, connected, connectionError, presence]);

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime() {
  return useContext(RealtimeContext);
}
