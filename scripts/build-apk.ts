import {execFileSync} from 'child_process';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function parseArgs(argv: string[]): {
  serverUrl: string;
  requireActivation: boolean;
  skipSync: boolean;
} {
  let serverUrl = (process.env.VITE_API_BASE_URL || '').trim();
  let requireActivation = true;
  let skipSync = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--server' && argv[i + 1]) {
      serverUrl = argv[++i].trim();
    } else if (arg.startsWith('--server=')) {
      serverUrl = arg.slice('--server='.length).trim();
    } else if (arg === '--open-access') {
      requireActivation = false;
    } else if (arg === '--skip-sync') {
      skipSync = true;
    }
  }

  return {serverUrl, requireActivation, skipSync};
}

function validateServerUrl(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '');
  if (!cleaned) {
    throw new Error(
      'Informe a URL HTTPS do servidor em nuvem usando --server https://seu-servidor.run.app',
    );
  }
  const parsed = new URL(cleaned);
  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (!isHttps && !isLocalHttp) {
    throw new Error('A URL do servidor deve usar HTTPS (ou http://localhost para testes locais).');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function main(): void {
  const {serverUrl, requireActivation, skipSync} = parseArgs(process.argv.slice(2));
  const validatedUrl = validateServerUrl(serverUrl);

  const line = '======================================================================';
  console.log('');
  console.log(line);
  console.log('  [MODELO MESTRE PC] Preparação de Build APK Offline (APR Digital Pro)');
  console.log(line);
  console.log(`  Servidor em Nuvem     : ${validatedUrl}`);
  console.log(
    `  Controle de Acessos   : ${requireActivation ? 'ATIVADO (exige chave liberada no Painel Mestre)' : 'ABERTO (sem trava local)'}`,
  );
  console.log('  Segurança SMTP        : Senhas mantidas 100% no servidor em nuvem');
  console.log(line);

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const buildEnv: NodeJS.ProcessEnv = {
    ...process.env,
    VITE_API_BASE_URL: validatedUrl,
    VITE_REQUIRE_ACTIVATION: requireActivation ? 'true' : 'false',
  };

  console.log('\n[1/2] Compilando interface offline (dist/) apontando para o servidor em nuvem...');
  execFileSync(npxCmd, ['vite', 'build'], {
    cwd: ROOT_DIR,
    env: buildEnv,
    stdio: 'inherit',
  });

  const androidDir = path.resolve(ROOT_DIR, 'android');
  const hasCapacitorCli = fs.existsSync(path.resolve(ROOT_DIR, 'node_modules/@capacitor/cli'));

  if (!skipSync && hasCapacitorCli && fs.existsSync(androidDir)) {
    console.log('\n[2/2] Sincronizando bundle com o projeto Android (Capacitor)...');
    execFileSync(npxCmd, ['cap', 'sync', 'android'], {
      cwd: ROOT_DIR,
      env: buildEnv,
      stdio: 'inherit',
    });
    console.log('\n[PRONTO] Projeto Android atualizado!');
    console.log('  Próximo passo: execute `npx cap open android` e clique em');
    console.log('  Build -> Build Bundle(s) / APK(s) -> Build APK(s) no Android Studio.\n');
  } else {
    console.log('\n[2/2] Bundle offline (dist/) gerado com sucesso!');
    console.log('  Para gerar o arquivo .apk no seu PC pela primeira vez:');
    console.log('    1) npm install @capacitor/core @capacitor/android && npm install -D @capacitor/cli');
    console.log('    2) npx cap add android && npx cap sync android');
    console.log('    3) npx cap open android  ->  Build -> Build APK(s)');
    console.log('  Depois distribua o .apk aos técnicos e controle as vagas no Painel Mestre.\n');
  }
}

try {
  main();
} catch (err) {
  console.error('\n[ERRO APK BUILD]', err instanceof Error ? err.message : String(err));
  process.exit(1);
}
