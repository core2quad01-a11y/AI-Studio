/**
 * Configuração pronta para empacotamento mobile offline (APK Android) via Capacitor.
 * Mantém a interface empacotada no celular (dist/) e aponta as chamadas de API,
 * geração de PDF e envio SMTP para o servidor na nuvem via VITE_API_BASE_URL.
 *
 * Veja o passo a passo completo em MOBILE_BUILD_GUIDE.md.
 */
const config = {
  appId: 'br.com.infolic.aprdigital',
  appName: 'APR Digital Pro',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
