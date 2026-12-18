import React from 'react';
import ReactDOM from 'react-dom/client';
import './vendor/sakuga-vfx/button.js';
import './vendor/sakuga-vfx/tabs.js';
import './vendor/sakuga-vfx/toast.js';
import './sakuga-vfx-theme.js';
import App from './App.jsx';
import './sakuga-vfx-theme.css';
import { AsentumProvider } from '@asentum/connect';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AsentumProvider
      // @asentum/connect uses the Asentum REST contract API at POST /view.
      rpc="https://testnet.asentum.com"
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
