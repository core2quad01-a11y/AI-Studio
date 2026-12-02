import type {TipoServicoTelecom} from '../types/apr';

export interface IspChecklistQuestion {
  id: string;
  col: 1 | 2;
  pergunta: string;
}

export interface IspRiscoOption {
  num: number;
  label: string;
}

export interface IspEpiOption {
  id: string;
  label: string;
}

export interface IspControleOption {
  id: string;
  label: string;
}

export const ISP_PERGUNTAS_PREVIAS: IspChecklistQuestion[] = [
  {id: 'q1', col: 1, pergunta: 'Eu já realizei este trabalho antes?'},
  {id: 'q4', col: 2, pergunta: 'Estou ciente de minhas responsabilidades'},
  {id: 'q2', col: 1, pergunta: 'Eu tenho as habilidades, conhecimento e as permissões de trabalho?'},
  {id: 'q5', col: 2, pergunta: 'Há uma avaliação de risco ou ordem de serviço?'},
  {id: 'q3', col: 1, pergunta: 'Todos os riscos estão controlados adequadamente'},
  {id: 'q6', col: 2, pergunta: 'Recebi treinamentos para a atividade'},
];

export const ISP_RISCOS_LISTA: IspRiscoOption[] = [
  {num: 1, label: 'Atingido por'},
  {num: 2, label: 'Atropelamento'},
  {num: 3, label: 'Bater contra'},
  {num: 4, label: 'Calor'},
  {num: 5, label: 'Choque elétrico'},
  {num: 6, label: 'Curto circuito'},
  {num: 7, label: 'Condições climáticas'},
  {num: 8, label: 'Colisão'},
  {num: 9, label: 'Esforço físico'},
  {num: 10, label: 'Ferramentas inadequadas'},
  {num: 11, label: 'Posição antiergonômica'},
  {num: 12, label: 'Piso irregular/escorregadio'},
  {num: 13, label: 'Poeiras'},
  {num: 14, label: 'Fumos metálicos'},
  {num: 15, label: 'Quedas de objetos'},
  {num: 16, label: 'Carga suspensa'},
  {num: 17, label: 'Queda de pessoas'},
  {num: 18, label: 'Radiações'},
  {num: 19, label: 'Ruído'},
  {num: 20, label: 'Tombamento'},
  {num: 21, label: 'Vasos pressurizados'},
  {num: 22, label: 'Vazamento'},
  {num: 23, label: 'Espaço confinado'},
  {num: 24, label: 'Projeção partículas'},
  {num: 25, label: 'Incêndio/explosão'},
  {num: 26, label: 'Produtos químicos'},
  {num: 27, label: 'Iluminação deficiente'},
  {num: 28, label: 'Trabalho em altura'},
  {num: 29, label: 'Rompimento cabo/cinta'},
  {num: 30, label: 'Içamento de materiais'},
  {num: 31, label: 'Movimentação de cargas'},
];

export const ISP_EPIS_LISTA: IspEpiOption[] = [
  // Coluna 1
  {id: 'avental_raspa', label: 'Avental de raspa'},
  {id: 'bota_borracha', label: 'Bota de borracha'},
  {id: 'botina_couro', label: 'Botina de couro'},
  {id: 'capacete_jugular', label: 'Capacete com jugular'},
  {id: 'cinto_seguranca', label: 'Cinto de segurança'},
  {id: 'luva_antivibracao', label: 'Luva anti vibração'},
  // Coluna 2
  {id: 'uniforme', label: 'Uniforme'},
  {id: 'creme_protetor', label: 'Creme protetor'},
  {id: 'luvas_seguranca', label: 'Luvas de segurança'},
  {id: 'mascara_solda', label: 'Máscara de solda'},
  {id: 'oculos_protecao', label: 'Óculos de proteção'},
  {id: 'colete_sinalizacao', label: 'Colete sinalização'},
  // Coluna 3
  {id: 'perneira_couro', label: 'Perneira de couro'},
  {id: 'protetor_auricular', label: 'Protetor auricular'},
  {id: 'protetor_facial', label: 'Protetor facial'},
  {id: 'mascara_descartavel', label: 'Máscara descartável'},
  {id: 'mascara_semifacial', label: 'Máscara semi-facial'},
  {id: 'abafador_ruido', label: 'Abafador de ruído'},
];

export const ISP_CONTROLES_LISTA: IspControleOption[] = [
  // Coluna 1
  {id: 'escoramento', label: 'Escoramento'},
  {id: 'ferramentas_boas', label: 'Ferramentas em boas condições'},
  {id: 'area_limpa', label: 'Manter a área limpa e organizada'},
  {id: 'checklist_equip', label: 'Realizar check list de equipamentos'},
  // Coluna 2
  {id: 'distancia_segura', label: 'Manter distância segura dos equipamentos'},
  {id: 'nao_sob_cargas', label: 'Não ficar sob cargas suspensas'},
  {id: 'proteger_inflamaveis', label: 'Proteger materiais inflamáveis'},
  {id: 'bloqueio_energia', label: 'Realizar bloqueio de fonte de energia'},
  // Coluna 3
  {id: 'sinalizar_local', label: 'Sinalizar o local'},
  {id: 'utilizar_epis', label: 'Utilizar os EPIs'},
  {id: 'realizar_isolamento', label: 'Realizar isolamento'},
];

export interface TelecomDefaultPlanejamento {
  oQueFazer: string;
  comoFazer: string;
  oQueNecessito: string;
  comoIncidente: string;
  oQueFareiEvitar: string;
  riscosPadrao: number[];
  episPadrao: string[];
  controlesPadrao: string[];
}

export function getIspPresetByServico(servico: TipoServicoTelecom): TelecomDefaultPlanejamento {
  switch (servico) {
    case 'Instalação de Internet (FTTH / Cliente)':
      return {
        oQueFazer: 'Instalação de internet FTTH e lançamento de cabo drop óptico até o cliente.',
        comoFazer: 'Inspeção do poste, amarração de escada, lançamento de drop na fachada, conectorização e ativação de ONU.',
        oQueNecessito: 'Escada extensiva, cinto paraquedista, detector de tensão, clivador, power meter, cones e EPIs.',
        comoIncidente: 'Queda de altura, contato com rede elétrica BT/MT, atropelamento na via ou estilhaço de fibra.',
        oQueFareiEvitar: 'Sinalizar via com cones, amarrar escada, usar cinto, luvas e óculos de proteção contra fibra.',
        riscosPadrao: [2, 5, 6, 7, 10, 15, 17, 24, 28],
        episPadrao: ['botina_couro', 'capacete_jugular', 'cinto_seguranca', 'uniforme', 'luvas_seguranca', 'oculos_protecao', 'colete_sinalizacao'],
        controlesPadrao: ['ferramentas_boas', 'area_limpa', 'checklist_equip', 'distancia_segura', 'sinalizar_local', 'utilizar_epis', 'realizar_isolamento'],
      };
    case 'Reparo em Cliente (Residencial / Empresarial)':
      return {
        oQueFazer: 'Reparo de conexão e substituição de conector ou patch cord óptico em cliente.',
        comoFazer: 'Teste de sinal óptico com Power Meter, verificação do trajeto do drop e troca de conector SC/APC.',
        oQueNecessito: 'Power meter, clivador, decapador, escada, óculos de proteção e luvas.',
        comoIncidente: 'Exposição ocular a laser/fibra, choque elétrico em fonte ou queda de escada.',
        oQueFareiEvitar: 'Medir potência antes de inspecionar fibra, usar óculos e posicionar escada em piso firme.',
        riscosPadrao: [5, 10, 11, 12, 17, 18, 24, 28],
        episPadrao: ['botina_couro', 'capacete_jugular', 'uniforme', 'luvas_seguranca', 'oculos_protecao'],
        controlesPadrao: ['ferramentas_boas', 'area_limpa', 'checklist_equip', 'utilizar_epis'],
      };
    case 'Reparo em Rede UTP / Metálica':
      return {
        oQueFazer: 'Reparo e conectorização em rede UTP / cabo metálico aéreo ou interno.',
        comoFazer: 'Teste de ausência de tensão induzida, inspeção do vão, substituição e crimpagem do cabo.',
        oQueNecessito: 'Detector de tensão, escada amarrada, cinto paraquedista, alicate de crimpagem e EPIs.',
        comoIncidente: 'Choque elétrico por contato/indução em cabo metálico, queda de altura ou corte manual.',
        oQueFareiEvitar: 'Testar ausência de tensão antes do toque, usar luva isolante/segurança, cinto e sinalização.',
        riscosPadrao: [2, 5, 6, 10, 15, 17, 28, 29],
        episPadrao: ['botina_couro', 'capacete_jugular', 'cinto_seguranca', 'uniforme', 'luvas_seguranca', 'oculos_protecao', 'colete_sinalizacao'],
        controlesPadrao: ['ferramentas_boas', 'checklist_equip', 'distancia_segura', 'bloqueio_energia', 'sinalizar_local', 'utilizar_epis', 'realizar_isolamento'],
      };
    case 'Reparo em Rede Óptica / Backbone':
      return {
        oQueFazer: 'Reparo em rede óptica / backbone e fusão em Caixa de Emenda Óptica (CEO).',
        comoFazer: 'Sinalização da via, acesso ao poste com escada e cinto, descida da CEO, fusão e testes OTDR.',
        oQueNecessito: 'Máquina de fusão, clivador, OTDR, power meter, escada, cinto, coletor de fibra e cones.',
        comoIncidente: 'Queda de altura, choque elétrico no poste, atropelamento ou lesão ocular por laser/fibra.',
        oQueFareiEvitar: 'Isolar área com cones, verificar distância da rede elétrica, usar cinto e óculos de proteção.',
        riscosPadrao: [2, 5, 6, 7, 15, 17, 18, 24, 28],
        episPadrao: ['botina_couro', 'capacete_jugular', 'cinto_seguranca', 'uniforme', 'luvas_seguranca', 'oculos_protecao', 'colete_sinalizacao'],
        controlesPadrao: ['ferramentas_boas', 'area_limpa', 'checklist_equip', 'distancia_segura', 'sinalizar_local', 'utilizar_epis', 'realizar_isolamento'],
      };
  }
}
