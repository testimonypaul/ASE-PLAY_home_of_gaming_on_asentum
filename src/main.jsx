import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { AsentumProvider } from '@asentum/connect';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AsentumProvider
      rpc="https://testnet.asentum.com"
      allowCustomRpc={false}
      dappName="AseBet Multiplier"
      telegramBot="AsentumWalletBot"
      persist={true}
      onConnect={(address) => console.log('Connected:', address)}
      onDisconnect={() => console.log('Disconnected')}
    >
      <App />
    </AsentumProvider>
  </React.StrictMode>,
);