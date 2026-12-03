import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { AsentumProvider } from '@asentum/connect';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AsentumProvider
      // Current public Asentum testnet RPC (chain 1423). The older testnet host
      // belongs to the previous network endpoint and cannot read these contracts.
      rpc="https://explorer.asentum.com"
      allowCustomRpc={false}
      dappName="ASE-PLAY"
      telegramBot="AsentumWalletBot"
      persist={true}
      onConnect={(address) => console.log('Connected:', address)}
      onDisconnect={() => console.log('Disconnected')}
    >
      <App />
    </AsentumProvider>
  </React.StrictMode>,
);
