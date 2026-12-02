import type {TipoServicoTelecom} from '../types/apr';

export interface ChecklistItem {
  id: string;
  norma: string;
  pergunta: string;
}

export interface RiscoItem {
  id: string;
  perigo: string;
  categoria: string;
  ativo: boolean;
  probabilidade: number;
  severidade: number;
}

export interface EpiItem {
  id: string;
  nome: string;
  ca: string;
  selecionado: boolean;
}

export interface ServicoPreset {
  servico: TipoServicoTelecom;
  descricaoPadrao: string;
  checklist: ChecklistItem[];
  riscos: RiscoItem[];
  epis: EpiItem[];
}

export const SERVICOS_TELECOM: TipoServicoTelecom[] = [
  'Instalação de Internet (FTTH / Cliente)',
  'Reparo em Cliente (Residencial / Empresarial)',
  'Reparo em Rede UTP / Metálica',
  'Reparo em Rede Óptica / Backbone',
];

const CHECKLIST_BASE: ChecklistItem[] = [
  {
    id: 'chk-escada',
    norma: 'NR-35',
    pergunta:
      'A escada extensiva/tesoura foi inspecionada, possui sapatas antiderrapantes íntegras e está amarrada com segurança no poste ou fachada?',
  },
  {
    id: 'chk-eletrica',
    norma: 'NR-10',
    pergunta:
      'Foi verificada a distância de segurança da rede elétrica de Baixa Tensão (BT) ou Média Tensão (MT) e ausência de tensão em ferragens?',
  },
  {
    id: 'chk-cinto',
    norma: 'NR-35',
    pergunta:
      'O cinto de segurança tipo paraquedista, talabarte e trava-quedas foram inspecionados antes da subida?',
  },
  {
    id: 'chk-sinalizacao',
    norma: 'NR-01 / Via',
    pergunta:
      'A área de trabalho em calçada ou via pública está isolada e sinalizada com cones e bandeirolas visíveis?',
  },
];

const CHECKLIST_POR_SERVICO: Record<TipoServicoTelecom, ChecklistItem[]> = {
  'Instalação de Internet (FTTH / Cliente)': [
    ...CHECKLIST_BASE,
    {
      id: 'chk-ftth-fibra',
      norma: 'Óptica',
      pergunta:
        'Óculos de proteção contra estilhaços de fibra óptica e recipiente rígido de descarte de pontas estão disponíveis no posto?',
    },
    {
      id: 'chk-ftth-poste',
      norma: 'NR-35',
      pergunta:
        'A base do poste foi inspecionada (sem rachaduras, inclinação crítica ou exposição de ferragem) antes do apoio da escada?',
    },
  ],
  'Reparo em Cliente (Residencial / Empresarial)': [
    ...CHECKLIST_BASE,
    {
      id: 'chk-rep-laser',
      norma: 'Óptica',
      pergunta:
        'O link óptico foi verificado com Power Meter antes de inspeção visual, utilizando óculos de proteção adequados?',
    },
    {
      id: 'chk-rep-tomada',
      norma: 'NR-10',
      pergunta:
        'A alimentação elétrica da ONU/roteador e pontos de passagem interna foram verificados contra choques ou cabos desencapados?',
    },
  ],
  'Reparo em Rede UTP / Metálica': [
    ...CHECKLIST_BASE,
    {
      id: 'chk-utp-inducao',
      norma: 'NR-10',
      pergunta:
        'Foi testada a ausência de tensão induzida ou contato acidental no cabo metálico/mensageiro com detector apropriado?',
    },
    {
      id: 'chk-utp-corte',
      norma: 'Mecânico',
      pergunta:
        'Ferramentas de decapagem/corte estão em bom estado e luvas de proteção mecânica estão em uso?',
    },
  ],
  'Reparo em Rede Óptica / Backbone': [
    ...CHECKLIST_BASE,
    {
      id: 'chk-bb-laser',
      norma: 'Óptica / Laser',
      pergunta:
        'Atenção a feixe laser invisível de alta potência (Backbone/DWDM): proibido olhar diretamente para fibras ativas; usar Power Meter e coletor de estilhaços?',
    },
    {
      id: 'chk-bb-fusao',
      norma: 'Fusão',
      pergunta:
        'A máquina de fusão, clivador e álcool isopropílico estão em bancada estável e longe de fontes de ignição?',
    },
  ],
};

const RISCOS_POR_SERVICO: Record<TipoServicoTelecom, RiscoItem[]> = {
  'Instalação de Internet (FTTH / Cliente)': [
    {
      id: 'r-altura',
      perigo: 'Queda de altura em escada ou poste (desnível > 2m)',
      categoria: 'Altura / Queda',
      ativo: true,
      probabilidade: 3,
      severidade: 4,
    },
    {
      id: 'r-eletrico',
      perigo: 'Contato acidental com rede elétrica BT/MT ou ferragem energizada',
      categoria: 'Risco Elétrico',
      ativo: true,
      probabilidade: 2,
      severidade: 5,
    },
    {
      id: 'r-fibra',
      perigo: 'Perfuração ou lesão ocular por estilhaço de fibra óptica',
      categoria: 'Fibra / Óptico',
      ativo: true,
      probabilidade: 3,
      severidade: 3,
    },
    {
      id: 'r-transito',
      perigo: 'Atropelamento ou colisão em escada próxima à via pública',
      categoria: 'Trânsito / Via',
      ativo: true,
      probabilidade: 3,
      severidade: 4,
    },
  ],
  'Reparo em Cliente (Residencial / Empresarial)': [
    {
      id: 'r-altura',
      perigo: 'Queda de altura em escada ou acesso a telhado/forro',
      categoria: 'Altura / Queda',
      ativo: true,
      probabilidade: 2,
      severidade: 4,
    },
    {
      id: 'r-fibra',
      perigo: 'Exposição ocular a laser ou fragmentos de fibra na troca de conector',
      categoria: 'Fibra / Óptico',
      ativo: true,
      probabilidade: 3,
      severidade: 3,
    },
    {
      id: 'r-corte',
      perigo: 'Corte nas mãos com estilete, clivador ou abraçadeiras',
      categoria: 'Mecânico / Corte',
      ativo: true,
      probabilidade: 3,
      severidade: 2,
    },
    {
      id: 'r-eletrico',
      perigo: 'Choque elétrico em quadro de distribuição ou fonte de alimentação',
      categoria: 'Risco Elétrico',
      ativo: true,
      probabilidade: 2,
      severidade: 4,
    },
  ],
  'Reparo em Rede UTP / Metálica': [
    {
      id: 'r-altura',
      perigo: 'Queda de altura durante lançamento ou reparo em escada',
      categoria: 'Altura / Queda',
      ativo: true,
      probabilidade: 3,
      severidade: 4,
    },
    {
      id: 'r-eletrico',
      perigo: 'Energização acidental de cabo metálico/mensageiro em poste',
      categoria: 'Risco Elétrico',
      ativo: true,
      probabilidade: 3,
      severidade: 5,
    },
    {
      id: 'r-corte',
      perigo: 'Corte/escoriação com fio guia, aço mensageiro e decapadores',
      categoria: 'Mecânico / Corte',
      ativo: true,
      probabilidade: 4,
      severidade: 2,
    },
    {
      id: 'r-transito',
      perigo: 'Atropelamento durante movimentação junto ao meio-fio',
      categoria: 'Trânsito / Via',
      ativo: true,
      probabilidade: 3,
      severidade: 4,
    },
  ],
  'Reparo em Rede Óptica / Backbone': [
    {
      id: 'r-altura',
      perigo: 'Queda de altura em acesso à caixa de emenda aérea (CEO) no poste',
      categoria: 'Altura / Queda',
      ativo: true,
      probabilidade: 3,
      severidade: 5,
    },
    {
      id: 'r-eletrico',
      perigo: 'Proximidade com rede elétrica de média/baixa tensão no poste',
      categoria: 'Risco Elétrico',
      ativo: true,
      probabilidade: 2,
      severidade: 5,
    },
    {
      id: 'r-laser',
      perigo: 'Queimadura retiniana por laser de alta potência e microestilhaços de vidro',
      categoria: 'Laser / Óptico',
      ativo: true,
      probabilidade: 3,
      severidade: 4,
    },
    {
      id: 'r-transito',
      perigo: 'Atropelamento em rodovia ou via arterial durante emenda em veículo',
      categoria: 'Trânsito / Via',
      ativo: true,
      probabilidade: 3,
      severidade: 5,
    },
  ],
};

const EPIS_POR_SERVICO: Record<TipoServicoTelecom, EpiItem[]> = {
  'Instalação de Internet (FTTH / Cliente)': [
    {id: 'epi-capacete', nome: 'Capacete Classe B com Jugular', ca: 'CA 36.142', selecionado: true},
    {id: 'epi-oculos', nome: 'Óculos de Proteção Incolor Antirrisco', ca: 'CA 18.234', selecionado: true},
    {id: 'epi-cinto', nome: 'Cinto Paraquedista + Talabarte de Posicionamento', ca: 'CA 38.109', selecionado: true},
    {id: 'epi-luva-mec', nome: 'Luva de Vaqueta / Tato para Cabos', ca: 'CA 27.411', selecionado: true},
    {id: 'epi-luva-iso', nome: 'Luva Isolante de Borracha (BT)', ca: 'CA 19.820', selecionado: true},
    {id: 'epi-calcado', nome: 'Botina Isolante com Sola Antiderrapante', ca: 'CA 41.502', selecionado: true},
  ],
  'Reparo em Cliente (Residencial / Empresarial)': [
    {id: 'epi-capacete', nome: 'Capacete com Jugular (se uso de escada)', ca: 'CA 36.142', selecionado: true},
    {id: 'epi-oculos', nome: 'Óculos de Proteção para Fibra Óptica', ca: 'CA 18.234', selecionado: true},
    {id: 'epi-cinto', nome: 'Cinto Paraquedista + Talabarte (se > 2m)', ca: 'CA 38.109', selecionado: false},
    {id: 'epi-luva-mec', nome: 'Luva Anticorte / Tato Fino', ca: 'CA 27.411', selecionado: true},
    {id: 'epi-calcado', nome: 'Calçado de Segurança Dielétrico', ca: 'CA 41.502', selecionado: true},
  ],
  'Reparo em Rede UTP / Metálica': [
    {id: 'epi-capacete', nome: 'Capacete Classe B com Jugular', ca: 'CA 36.142', selecionado: true},
    {id: 'epi-oculos', nome: 'Óculos de Segurança Amplo Espectro', ca: 'CA 18.234', selecionado: true},
    {id: 'epi-cinto', nome: 'Cinto Paraquedista + Talabarte Duplo', ca: 'CA 38.109', selecionado: true},
    {id: 'epi-luva-iso', nome: 'Luva Isolante de Borracha + Cobertura', ca: 'CA 19.820', selecionado: true},
    {id: 'epi-luva-mec', nome: 'Luva de Raspa/Vaqueta para Cabo Mensageiro', ca: 'CA 27.411', selecionado: true},
    {id: 'epi-calcado', nome: 'Botina Isolante Antiderrapante', ca: 'CA 41.502', selecionado: true},
  ],
  'Reparo em Rede Óptica / Backbone': [
    {id: 'epi-capacete', nome: 'Capacete Classe B com Jugular', ca: 'CA 36.142', selecionado: true},
    {id: 'epi-oculos-laser', nome: 'Óculos de Proteção Óptica / Filtro Laser', ca: 'CA 18.234', selecionado: true},
    {id: 'epi-cinto', nome: 'Cinto Paraquedista + Talabarte + Trava-quedas', ca: 'CA 38.109', selecionado: true},
    {id: 'epi-luva-iso', nome: 'Luva Isolante de Borracha (BT)', ca: 'CA 19.820', selecionado: true},
    {id: 'epi-colete', nome: 'Colete Refletivo de Alta Visibilidade', ca: 'CA 39.210', selecionado: true},
    {id: 'epi-calcado', nome: 'Botina Isolante Antiderrapante', ca: 'CA 41.502', selecionado: true},
  ],
};

const DESCRICAO_POR_SERVICO: Record<TipoServicoTelecom, string> = {
  'Instalação de Internet (FTTH / Cliente)':
    'Lançamento de cabo drop óptico da CTO no poste até a fachada do cliente com uso de escada extensiva amarrada, conectorização e ativação de ONU.',
  'Reparo em Cliente (Residencial / Empresarial)':
    'Diagnóstico de atenuação óptica, substituição de conector SC/APC ou cordão drop e verificação da alimentação elétrica da ONU.',
  'Reparo em Rede UTP / Metálica':
    'Inspeção de lance aéreo, teste de ausência de tensão em cabo metálico/mensageiro, substituição de trecho danificado e conectorização CAT6.',
  'Reparo em Rede Óptica / Backbone':
    'Descida e abertura de Caixa de Emenda Óptica (CEO) em poste, preparação e fusão de fibras com máquina de fusão e medição com OTDR/Power Meter.',
};

export function getPresetPorServico(servico: TipoServicoTelecom): ServicoPreset {
  return {
    servico,
    descricaoPadrao: DESCRICAO_POR_SERVICO[servico],
    checklist: CHECKLIST_POR_SERVICO[servico].map((item) => ({...item})),
    riscos: RISCOS_POR_SERVICO[servico].map((item) => ({...item})),
    epis: EPIS_POR_SERVICO[servico].map((item) => ({...item})),
  };
}
