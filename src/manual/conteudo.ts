/**
 * MANUAL DO SISTEMA — conteúdo.
 *
 * Regra do projeto: toda entrega que cria ou muda um recurso atualiza este arquivo
 * (capítulo do módulo + uma linha em NOVIDADES) no mesmo commit. Veja CLAUDE.md.
 *
 * Cada capítulo diz para quais perfis aparece (papeis) e de qual módulo depende (modulo).
 * Na tela, a pessoa só vê os capítulos dos módulos visíveis para ela, e dentro de cada
 * capítulo só os blocos do seu perfil. Os vídeos são cadastrados pelo administrador na
 * própria tela do manual (tabela manual_videos), pelo id do capítulo.
 */

export type PapelManual = 'admin' | 'vendas' | 'imobiliaria' | 'corretor' | 'recepcao';
export type ModuloManual =
  | 'geral' | 'inicio' | 'espelho' | 'pastas' | 'funil' | 'propostas' | 'contratos' | 'leads'
  | 'portal' | 'rodadas' | 'treinamentos' | 'meeting' | 'tv' | 'corretores' | 'imobiliarias' | 'empreendimento'
  | 'tabela' | 'escolha' | 'gestao' | 'indices' | 'cronograma' | 'sugestoes' | 'fluxo';

export interface Bloco {
  titulo: string;
  papeis?: PapelManual[];   // vazio = todos os perfis do capítulo
  texto?: string;
  passos?: string[];        // lista numerada
  itens?: string[];         // lista simples
  dica?: string;
  atencao?: string;
}
export interface Capitulo {
  id: string;
  modulo: ModuloManual;
  titulo: string;
  papeis: PapelManual[];
  resumo: string;
  /** O que se espera de cada perfil neste módulo (aparece no topo do capítulo). */
  responsabilidades?: Partial<Record<PapelManual, string[]>>;
  blocos: Bloco[];
}

export const ROTULO_PAPEL: Record<PapelManual, string> = {
  admin: 'Administrador', vendas: 'Sec. Vendas', imobiliaria: 'Imobiliária', corretor: 'Corretor', recepcao: 'Recepcionista',
};

const EQUIPE: PapelManual[] = ['admin', 'vendas'];
const PARCEIROS: PapelManual[] = ['imobiliaria', 'corretor'];
const TODOS: PapelManual[] = ['admin', 'vendas', 'imobiliaria', 'corretor'];

/** Atualizado a cada entrega (data da última revisão do manual). */
export const REVISAO_MANUAL = '01/01/2027';

export const NOVIDADES: { data: string; titulo: string; itens: string[]; papeis?: PapelManual[] }[] = [
  { data: '01/01/2027', titulo: 'Comissão: escolher de quais parcelas do sinal ela sai', papeis: EQUIPE, itens: ['Na proposta, em “Comissão”, cada parcela do sinal tem a opção “Destacar comissão”. Desmarque para a comissão não sair daquela parcela: ela fica inteira para o incorporador, e o total da comissão sai das outras, na mesma proporção.', 'Vale também para a Carta Proposta, o Quadro Resumo, a Intermediação Imobiliária e o Fluxo consolidado.'] },
  { data: '30/12/2026', titulo: 'Funções ligadas uma a uma', papeis: ['admin'], itens: ['Cada função do sistema pode ser ligada ou desligada para a sua empresa, ou só para um empreendimento, pela equipe do Gestor SV. O que estiver desligado some do menu e do manual; nada é apagado.', 'Sem a leitura de documentos com IA, os campos de “Partes do contrato” já abrem para preencher à mão.'] },
  { data: '30/12/2026', titulo: 'O sistema agora se chama Gestor SV', itens: ['A tela de entrada, os avisos, o manual e o ícone da aba do navegador passam a usar o nome Gestor SV. Endereço, login e senha continuam os mesmos.'] },
  { data: '30/12/2026', titulo: 'Assinaturas: ordem dos cartões', itens: ['No “Quadro por etapa”, quem entrou por último na etapa aparece em cima, e o mais antigo fica embaixo.', 'Os cartões não passam mais por cima da coluna ao lado, e o nome do cliente aparece inteiro.'] },
  { data: '30/12/2026', titulo: 'Reabrir proposta cancelada', papeis: EQUIPE, itens: ['A proposta cancelada tem o botão “Reabrir proposta”: ela volta com o mesmo código, cliente e fluxo, para ajustar e enviar para análise de novo. Vale também para proposta cancelada por “Cancelar contrato”.'] },
  { data: '30/12/2026', titulo: 'Fila de envio automático para a D4Sign', papeis: ['vendas', 'admin'], itens: ['Monte e envie quantos contratos quiser em sequência: quando a cota de chamadas da D4Sign por hora acaba, os próximos entram na fila e o sistema envia sozinho, na ordem.', 'Em Assinaturas, o quadro “Fila de envio” mostra a posição e a previsão de cada contrato, com “Passar para a frente” e “Tirar da fila”. O administrador define o horário de envio e pode pausar a fila da incorporadora.', 'Montar, conferir a prévia e descartar o envelope não gastam mais chamadas da D4Sign.'] },
  { data: '30/12/2026', titulo: 'Status das assinaturas da D4Sign', papeis: ['vendas', 'admin'], itens: ['O “Atualizar status” reconhece cada assinante mesmo quando o casal usa o mesmo e-mail ou quando o assinante foi trocado direto na D4Sign.', 'Se alguém da D4Sign não corresponder a ninguém da lista do contrato, a tela avisa quem é e se já assinou.', 'No painel de Assinaturas, erro em um envelope não interrompe os outros, e o aviso diz quais unidades faltaram.'] },
  { data: '30/12/2026', titulo: 'Contrato sem intermediação', papeis: ['vendas', 'admin'], itens: ['Em Contratos, no quadro “Emissão”, a opção “Contrato sem intermediação” serve para vendas sem coordenação e sem comissão: a comissão sai com traço no Quadro Resumo e na Carta Proposta, a cláusula 9 diz só que não houve intermediação, e a Intermediação Imobiliária não é emitida.'] },
  {
    data: '27/12/2026', titulo: 'Simulador sem preços de exemplo', papeis: ['admin'],
    itens: ['Empreendimento novo começa com o simulador vazio. Ele só mostra preços depois que o administrador cadastra os cenários em Portal › Simulador › “Configurar cenários”.'],
  },
  {
    data: '26/12/2026', titulo: 'Estrutura do prédio no espelho', papeis: ['admin'],
    itens: [
      'Em Cadastros › Empreendimentos, o cartão “Estrutura do prédio” define os pavimentos sem unidades: subsolos, térreo, mezaninos, pavimentos de garagem e pavimentos de lazer (na cobertura ou abaixo das unidades).',
      'Andares com lazer parcial (unidades e lazer no mesmo pavimento) mostram “Lazer” nas posições sem unidade. O espelho, a TV e a página pública passam a seguir essa estrutura.',
    ],
  },
  { data: '22/12/2026', titulo: 'Quadro Resumo: nova cláusula 4.3.5 (financiamento bancário)', papeis: ['vendas', 'admin'], itens: ['A cláusula 4.3.5 do Quadro Resumo foi reescrita: o comprador pode iniciar o financiamento a partir do habite-se; se comprovar o início em até 30 dias, o saldo segue no INCC até a averbação e depois IGP-M + 1% ao mês; sem a comprovação, IGP-M + 1% ao mês desde o habite-se (4.3.5.1 e 4.3.5.2). Vale para os documentos emitidos a partir de agora.'] },
  { data: '22/12/2026', titulo: 'VGV no funil e nas propostas', itens: ['No Funil de vendas, as colunas de Proposta aprovada a Assinado / Vendido mostram o VGV da etapa: a soma do valor das propostas aprovadas das unidades na coluna.', 'Em Propostas, cada quadro de status mostra também o VGV: a soma do valor das propostas daquele status.', 'O VGV acompanha os filtros do funil (imobiliária e busca). Passe o mouse para ver o valor exato.'] },
  {
    data: '19/12/2026', titulo: 'Um login para várias incorporadoras',
    itens: [
      'O mesmo e-mail pode ter acesso a várias incorporadoras que usam o Gestor SV. Quem já tem login pede o acesso à nova incorporadora na página de cadastro, com o mesmo e-mail e a mesma senha.',
      'Quem tem acesso a mais de uma escolhe a incorporadora no campo “Incorporadora”, no topo do menu. Cada incorporadora vê só os próprios dados.',
    ],
  },
  {
    data: '19/12/2026', titulo: 'Logins compartilhados com outras incorporadoras', papeis: ['admin'],
    itens: [
      'Em Imobiliárias e logins, ao criar um login com um e-mail que já existe em outra incorporadora, o sistema só libera o acesso aqui: a pessoa continua com a senha que já usa.',
      '“Remover” tira o acesso só desta incorporadora. Para login usado também em outra incorporadora, a nova senha é feita pela própria pessoa, em “Esqueci minha senha”.',
    ],
  },
  {
    data: '19/12/2026', titulo: 'Módulos conforme o contrato', papeis: ['admin'],
    itens: [
      'O sistema agora mostra só os módulos contratados pela sua incorporadora. Um módulo fora do contrato some do menu e de Empreendimento › Módulos.',
      'Os módulos contratados continuam podendo ser desligados por você em Empreendimento › Módulos. Para incluir um módulo, fale com a equipe do Gestor SV.',
      'Cronograma, Gestão do empreendimento e Índices também seguem o contrato da incorporadora.',
    ],
  },
  {
    data: '18/12/2026', titulo: 'Melhorias do Duo Haus nesta versão', papeis: EQUIPE,
    itens: [
      'Entraram as melhorias feitas no Duo Haus até 17/12: 2º proponente, atribuir e alterar proposta aprovada, financiamento direto, simulação em moeda estrangeira e de INCC, “Resumo para o cliente”, exportar propostas para o Excel, envio manual pela D4Sign, assinaturas para a imobiliária, responsável da imobiliária, Sugestões de melhoria, limite de unidades por pasta, aprovação sem Pix e dados da pasta sincronizados com o contrato.',
      'As regras são de cada empreendimento: Pix obrigatório, limite de unidades por pasta e a tabela de vendas para imobiliárias e corretores ficam em Empreendimento; a opção “Corretores e imobiliárias enviam propostas e vinculam pastas” fica em Propostas › Parâmetros da proposta. No Duo Haus valem as mesmas escolhas da produção; um empreendimento novo começa no padrão (Pix obrigatório, sem limite, corretor envia, tabela só para a equipe).',
      'Os preços continuam vindo da Tabela de vendas de cada empreendimento (o “Preço por m²” do Duo Haus não se aplica aqui).',
    ],
  },
  { data: '17/12/2026', titulo: 'Contrato com dois compradores (2º proponente)', itens: ['Na proposta, abaixo de “Pasta do comprador”, o campo “2º proponente (opcional)” liga a pasta de um segundo comprador pessoa física, da mesma imobiliária. O contrato sai com os dois, 50% para cada, cada um com o seu cônjuge quando houver.', 'A proposta só é aprovada com a documentação das duas pastas aprovada; na tela do contrato, cada proponente tem os seus documentos e as suas partes para conferir.'] },
  { data: '14/12/2026', titulo: 'Lista de propostas: conjunta com muitas unidades', itens: ['A proposta conjunta com mais de 3 unidades aparece resumida na lista (ex.: “PR-0080 a PR-0109” ou “PR-0074, PR-0075 e mais 4”), com a quantidade de unidades embaixo. Passe o mouse para ver todos os códigos e unidades.'] },
  { data: '12/12/2026', titulo: 'Trocar o perfil de um login', papeis: ['admin'], itens: ['Em Imobiliárias e logins › “Dados”, o administrador troca o perfil do login (ex.: Sec. Vendas → Administrador) e a imobiliária do corretor.'] },
  { data: '11/12/2026', titulo: 'Assinaturas para a imobiliária', itens: ['A imobiliária passa a ver, no menu “Assinaturas”, os contratos das suas pastas em assinatura: quem já assinou e quem falta.'] },
  { data: '10/12/2026', titulo: 'Modo TV sem o contador de status', papeis: EQUIPE, itens: ['O painel da direita do Modo TV mostra a marca, a última mudança e a hora, sem o contador de unidades por status.'] },
  { data: '10/12/2026', titulo: 'Novo status no espelho: Reserva técnica', itens: ['A unidade em “Reserva técnica” funciona como bloqueada: fica fora da venda e da simulação, não pode ser reservada nem receber proposta.'] },
  { data: '10/12/2026', titulo: 'Resumo da proposta para o cliente', itens: ['Na proposta, o botão “Resumo para o cliente” (canto inferior direito) gera o resumo sem o destacamento da comissão; no celular, abre o compartilhar para enviar pelo WhatsApp.'] },
  { data: '09/12/2026', titulo: 'Propostas: contagem por unidade e ordenação', itens: ['Os quadros de status contam unidades (a proposta conjunta conta uma por unidade), batendo com Contratos.', 'Clique no título de uma coluna da lista para ordenar (ordem alfabética ou por valor).'] },
  { data: '09/12/2026', titulo: 'Propostas: resumo por status e tabela no idioma do cliente', itens: ['No topo de Propostas, os quadros mostram quantas propostas há em cada status; clique num quadro para filtrar.', 'Na simulação em moeda estrangeira, a tabela sai no idioma da moeda (ou no que você escolher em “Idioma da tabela”).'] },
  { data: '09/12/2026', titulo: 'Proposta em moeda estrangeira', itens: ['Na proposta, “Simulação em moeda estrangeira” converte o fluxo para dólar, euro ou outra moeda, pela cotação do dia (Banco Central Europeu) ou por uma cotação que você digitar.'] },
  { data: '09/12/2026', titulo: 'Financiamento direto', papeis: ['admin'], itens: ['O administrador pode parcelar o financiamento em parcelas mensais depois da entrega. No PV, o saldo inteiro conta no mês do financiamento da tabela, qualquer que seja o prazo.'] },
  { data: '09/12/2026', titulo: 'Envio manual pela D4Sign', papeis: EQUIPE, itens: ['No envelope, “Enviar manualmente pela D4Sign” gera o PDF e a lista de assinantes para enviar pelo painel da D4Sign; depois, cole o link do documento e clique em “Vincular”.', 'Os avisos da D4Sign (cada assinatura, conclusão, cancelamento) não gastam mais chamadas da cota de 10 por hora.'] },
  { data: '09/12/2026', titulo: 'Alterar proposta conjunta aprovada', papeis: ['admin'], itens: ['“Alterar proposta aprovada” agora também funciona na proposta conjunta (aba “Conjunta”): todas as unidades do grupo voltam juntas para alteração.'] },
  { data: '09/12/2026', titulo: 'Intermediação sem o parágrafo de representantes', papeis: EQUIPE, itens: ['O instrumento de intermediação não traz mais o parágrafo “A IMOBILIÁRIA é representada neste ato por…”. O gestor da imobiliária e o coordenador de vendas continuam nas assinaturas.'] },
  { data: '09/12/2026', titulo: 'Sugestões de melhoria', itens: ['No rodapé do menu, “Sugerir melhoria” envia uma ideia, um erro ou uma dúvida, com print se quiser.', 'Em “Minhas sugestões”, acompanhe cada uma com o status (Nova, Em análise, Feita) e a resposta.'] },
  { data: '09/12/2026', titulo: 'Proposta: conta direto no campo', itens: ['Nos valores da grade da proposta, digite uma conta (ex.: 8537,44*4 ou (1000+500)/2): o resultado aparece embaixo enquanto você digita e vira o valor ao sair do campo.'] },
  { data: '09/12/2026', titulo: 'Propostas: atribuir e alterar aprovada', papeis: EQUIPE, itens: ['Na proposta, “Imobiliária e corretor” › “Atribuir” passa a simulação feita pela equipe para uma imobiliária (e um corretor dela), que passam a vê-la na lista.', 'O administrador pode desfazer a aprovação de uma proposta para alterar o fluxo (“Alterar proposta aprovada”), desde que o contrato não tenha sido enviado para assinatura; minutas emitidas são canceladas.'] },
  { data: '08/12/2026', titulo: 'Contratos e propostas', itens: ['Contratos: nova seção “Documentos do cliente” com os arquivos atuais da pasta, para conferir sem sair da tela; e o número da unidade no quadro “Unidade e quadro de áreas”.', 'Data de nascimento na conferência dos dados aparece no formato DD/MM/AAAA.', 'A proposta feita pela equipe e vinculada à pasta de um corretor passa a aparecer para o corretor e a imobiliária dele.'] },
  { data: '08/12/2026', titulo: 'Propostas: exportar para o Excel', papeis: EQUIPE, itens: ['Em Propostas, “Exportar (Excel)” baixa as propostas da lista (com a busca e o filtro atuais): código, status, unidade, imobiliária, cliente, corretor da pasta, valor de tabela, valor nominal e variação do PV em R$ e em %.'] },
  { data: '08/12/2026', titulo: 'Propostas: PV como variação', itens: ['Na lista de Propostas, a coluna “PV (variação)” mostra quanto o PV ficou acima ou abaixo da tabela: 99,51% aparece como -0,49% e 102% como +2,00%.'] },
  { data: '08/12/2026', titulo: 'Espelho: observação na dica', papeis: ['admin'], itens: ['Ao passar o mouse sobre a unidade, aparece também a observação da última mudança de status (só para o administrador).'] },
  { data: '08/12/2026', titulo: 'Quadro de áreas: baixar os dados atuais', papeis: ['admin'], itens: ['Em Contratos › configuração, “Baixar dados atuais” traz o quadro de áreas já cadastrado no formato do modelo, para completar e importar de novo.'] },
  { data: '08/12/2026', titulo: 'Espelho e reservas', papeis: EQUIPE, itens: ['No espelho, ao passar o mouse sobre uma unidade em negociação, aparecem também o cliente e a imobiliária.', 'Pasta de pessoa jurídica: na reserva e na proposta, a lista mostra o nome da empresa, e não o do representante.'] },
  { data: '07/12/2026', titulo: 'Propostas e reservas', papeis: EQUIPE, itens: ['Propostas › “Todas” não mostra mais as propostas canceladas nem as de pastas canceladas ou em devolução de Pix; para vê-las, filtre por “Cancelada”.', 'Ao vincular a pasta na reserva e na proposta, a lista começa pelo nome do cliente, depois a pasta aprovada (PA) e o número da pasta, em ordem alfabética.'] },
  { data: '07/12/2026', titulo: 'Proposta: simulação de INCC', papeis: ['admin'], itens: ['Nova seção “Simulação de INCC” antes da Comissão: informe o INCC ao ano e veja, mês a mês, quanto o cliente pagaria de correção na proposta e se o desconto não aplicado cobre essa correção; com download para o Excel.'] },
  { data: '07/12/2026', titulo: 'Simulação da unidade reservada', itens: ['Corretores e imobiliárias também simulam a unidade que está reservada para uma pasta deles.'] },
  { data: '07/12/2026', titulo: 'Pastas: filtro com vários status', itens: ['No filtro de status das Pastas, marque um ou mais status ao mesmo tempo.'] },
  { data: '07/12/2026', titulo: 'Espelho com mais espaço', papeis: EQUIPE, itens: ['“Últimas alterações” começa recolhida na lateral; clique na aba para abrir.'] },
  { data: '07/12/2026', titulo: 'Proposta: margem de desconto e resultado recolhido', itens: ['Com “Zerar PV”, a barra “Margem de desconto” define quanto do desconto possível em valor presente usar (de 50% até 85%; administrador até 100%).', 'O resultado (PV, valor total, captação) fica recolhido numa faixa com o status; clique nela para abrir.'] },
  { data: '06/12/2026', titulo: 'Tabela de vendas só para a equipe', papeis: ['admin'], itens: ['O menu “Tabela de vendas” saiu para imobiliárias e corretores. Para liberar, ligue “Tabela de vendas para imobiliárias e corretores” em Empreendimento › Módulos.'] },
  { data: '04/12/2026', titulo: 'Responsável da imobiliária', papeis: ['admin'], itens: ['Em Imobiliárias e logins › Dados: veja e troque o responsável que assina pela imobiliária, com nome, CPF e CRECI.'] },
  { data: '04/12/2026', titulo: 'Carta proposta e intermediação revisadas', papeis: EQUIPE, itens: ['Carta: vaga “01 (uma) vaga de uso rotativo”, todas as parcelas por boleto e assinaturas do cliente, da imobiliária e da vendedora.', 'Carta e contrato: no máximo 4 parcelas fixas de sinal; da 5ª em diante saem como parcelas únicas reajustáveis.', 'Carta e intermediação trazem a imobiliária da pasta, com o gestor assinando por ela.', 'Intermediação 1.1 com a sede da vendedora, a cidade, o registro da incorporação e a matrícula, como no Quadro Resumo.'] },
  { data: '04/12/2026', titulo: 'Propostas e pastas', itens: ['Proposta: ao trocar, adicionar ou tirar unidade, escolha “Manter o fluxo” (mesmas parcelas, PV recalculado) ou “Recomeçar pela tabela”.', 'Corretores e imobiliárias: a proposta passa a ser um simulador nas unidades disponíveis; salve o rascunho e a equipe de vendas dá sequência.', 'Pastas: nova aba “Pasta cancelada e devolução Pix”; “Todas as pastas” mostra só as ativas.'] },
  { data: '04/12/2026', titulo: 'Tabela de vendas com observações', itens: ['O PDF da tabela de vendas termina com as observações de correção, condições, comissão do corretor e registro do empreendimento.'] },
  { data: '04/12/2026', titulo: 'Contrato: assinaturas e endereço do cônjuge', papeis: EQUIPE, itens: ['Casados ou em união estável: o cônjuge sai no contrato com o mesmo endereço do comprador.', 'A linha da VENDEDORA mostra a razão social da SPE.', 'Sem “p.p.” nas assinaturas: cada representante da empresa e o gestor da imobiliária assinam com o próprio nome.', 'No envelope, o quadro “Onde cada um assina” lista as páginas de assinatura de cada pessoa.'] },
  { data: '04/12/2026', titulo: 'Pix do sinal deixa de ser obrigatório', itens: ['A pasta pode ser submetida ao incorporador sem o comprovante do Pix; ele aparece como “Opcional” e continua podendo ser anexado.', 'Administrador: a exigência liga e desliga em Empreendimento › Sinal via Pix na pasta › “Exigir o Pix para submeter a pasta”, em cada empreendimento.'] },
  {
    data: '04/12/2026', titulo: 'Contratos, pastas e funil', papeis: EQUIPE,
    itens: [
      'Emissão na ordem do PDF final: Carta Proposta, Intermediação, Quadro Resumo, Normas e os anexos fixos (Memorial Descritivo) no fim.',
      'Intermediação: a coordenação de vendas assina pelo sócio, sem “p.p.”.',
      'Carta Proposta: a parcela de financiamento mostra correção pelo INCC até o habite-se, e a vaga aparece como no Quadro Resumo (uso rotativo, não exclusiva).',
      'Cadastro da pasta e dados conferidos do contrato ficam sempre iguais (inclusive o cônjuge).',
      'Pastas: “Alterar imobiliária”, levando o corretor, a reserva e as propostas em andamento.',
      'Propostas abre com “Todas”; no funil, os cards mais recentes ficam em cima.',
    ],
  },
  {
    data: '04/12/2026', titulo: 'Simulação nos meses da tabela',
    itens: [
      'A simulação começa cada série no mês que está na tabela (Parâmetros da proposta e PDF da tabela de vendas). Antes ela andava um mês para cada mês passado desde o mês da tabela. Mês que já passou vai para o primeiro vencimento possível.',
    ],
  },
  {
    data: '04/12/2026', titulo: 'Tabela de vendas no menu',
    itens: [
      'Novo menu “Tabela de vendas”: resumo de cada tabela e os botões “Baixar PDF” e “PDF das disponíveis”. O PDF traz a logo no canto superior direito, cabeçalhos maiores e colunas de largura igual.',
    ],
  },
  {
    data: '01/12/2026', titulo: 'Atalhos no espelho, vínculos na pasta e relatório gerencial',
    itens: [
      'Pasta: guias “Reservas”, “Propostas” e “Contratos” com tudo o que está ligado a ela, e botão “Abrir” para cada proposta e contrato.',
      'Espelho 3D: o número de cada unidade aparece na fachada.',
      'Pastas: no resumo por imobiliária (ou por corretor), clique no título de uma coluna para ordenar; clique de novo para inverter.',
    ],
  },
  {
    data: '01/12/2026', titulo: 'Novidades da equipe: limite por pasta, aprovação sem Pix e atalhos', papeis: EQUIPE,
    itens: [
      'Empreendimento: “Limite de unidades por pasta” (vazio = sem limite).',
      'Pasta: o administrador pode “Aprovar sem Pix”, liberando reserva, proposta e contrato sem a submissão. A pasta aparece como “Aprovada sem Pix” até se regularizar.',
      'Espelho: na unidade reservada, “Simular proposta”; com proposta, “Abrir proposta”; com proposta aprovada, “Abrir contrato”.',
      'Espelho: “Relatório gerencial (PDF)” com indicadores, resumo por status, mapa por andar, imobiliárias e unidades em negociação. A planilha continua em “Planilha (CSV)”.',
    ],
  },
  {
    data: '02/12/2026', titulo: 'Cronograma de incorporação', papeis: ['admin'],
    itens: [
      'Novo grupo Incorporação no menu: “Cronograma” (antes do lançamento) e “Gestão do empreendimento” (depois do lançamento).',
      'Cronograma: todas as ações, da análise do terreno ao lançamento, com responsáveis, predecessoras e dias úteis (feriados nacionais e locais).',
      'Resumo com visão macro das fases, lançamento previsto × linha de base, impedimentos, atrasadas, próximos 15 dias e o que foi feito recentemente.',
      'Linha do tempo com caminho crítico, quadro por situação, lista completa e visão por responsável. Um clique marca a ação como concluída.',
      'Avisos por e-mail para os endereços informados em cada ação: ao concluir, ao liberar a próxima e quando está para vencer.',
      'Índices de mercado agora vêm do Ipeadata (o Banco Central recusa as consultas do servidor); a TR é buscada pelo navegador no “Atualizar agora”.',
    ],
  },
  {
    data: '02/12/2026', titulo: 'Gestão do Empreendimento', papeis: ['admin'],
    itens: [
      'Novo em Incorporação › Gestão do empreendimento: a viabilidade vira a Base 0 e cada acompanhamento vira uma fotografia, com o realizado e o a realizar mês a mês.',
      'O a realizar é calculado: receita do estoque (preço da tabela corrigido, velocidade e fluxo de pagamento), comissões, premiações, impostos, inadimplência, construção pela curva de obra e financiamento com juros até a entrega e amortização depois.',
      'Comparativo entre fotografias (contra a Base 0 ou a anterior), gráficos de evolução, ponte do resultado e exportação para Excel.',
      'Importação de relatórios do ERP (contas pagas, a pagar, recebidas e a receber) com de-para de contas guardado por projeto.',
    ],
  },
  {
    data: '02/12/2026', titulo: 'Índices de mercado e Reserva Técnica', papeis: ['admin', 'vendas'],
    itens: [
      'Novo em Relatórios › Índices: INCC-DI, INCC-M, CUB-GO, IPCA, IGP-M, IGP-DI, INPC, Selic, CDI e TR, atualizados sozinhos, com histórico, acumulados e calculadora de correção.',
      'Se uma fonte falhar, a tela avisa qual índice ficou sem atualizar.',
      'Novo status no espelho: Reserva Técnica (fora de venda, como Bloqueada).',
    ],
  },
  {
    data: '02/12/2026', titulo: 'Menu em grupos', papeis: ['admin', 'vendas'],
    itens: [
      'O menu lateral agora é organizado em grupos que abrem e fecham: Empreendimentos (Espelho, Tabela de vendas, Escolha de unidades), Vendas (Leads, Funil de vendas, Pastas, Propostas, Contratos), Canal de vendas (Portal do Corretor, Treinamentos, Rodadas de negócios, Meeting), Relatórios (Fluxo consolidado) e Cadastros (Empreendimentos, Montar empreendimento, Imobiliárias e logins).',
      'O grupo da página aberta já vem aberto; os outros ficam como você deixou.',
      'Assinaturas virou uma aba dentro de Vendas › Contratos.',
      'Cada perfil continua vendo os mesmos itens de antes; imobiliária e corretor seguem com a lista simples.',
    ],
  },
  {
    data: '02/12/2026', titulo: 'Proposta de lote',
    itens: [
      'No loteamento, a proposta usa os planos de pagamento da tabela (à vista, parcelas fixas, Tabela Price, mensais com semestrais), sem cálculo de valor presente.',
      'A aprovação segue o plano: dentro dele aprova sozinha; fora dele, a tela mostra o motivo e quem aprova.',
      'Administrador: planos de pagamento em “Montar empreendimento”, etapa Tabela de vendas.',
    ],
  },
  {
    data: '02/12/2026', titulo: 'Proposta só para unidade livre; comissão por empreendimento',
    itens: [
      'Só unidades Disponíveis ou Reservadas aparecem para simular e entram em proposta nova (em todos os empreendimentos).',
      'Em Parâmetros da proposta: coordenação de vendas opcional (não há, sai do sinal ou paga à parte) e prazo máximo, em meses, para destacar a comissão.',
    ],
  },
  {
    data: '02/12/2026', titulo: 'Loteamento e assistente de novo empreendimento',
    itens: [
      'Empreendimento horizontal: espelho por quadra e implantação com os lotes coloridos pelo status.',
      'Administrador: “Montar empreendimento” guia unidades ou lotes, tabela por classificação, implantação e ativação, sem depender do suporte.',
    ],
  },
  {
    data: '01/12/2026', titulo: 'Novidades do Duo Haus em todos os empreendimentos', papeis: EQUIPE,
    itens: [
      'Proposta conjunta, contraproposta, nome da proposta, novos status do espelho, contrato e envelope por unidade e comissão com coordenação de vendas valem em todos os empreendimentos.',
      'A proposta (inclusive a conjunta) usa a tabela de vendas vigente do empreendimento; tabela encerrada pede “Atualizar para a tabela vigente” antes de enviar.',
      'A tela inicial passa a ser “Início”; os gráficos por empreendimento ficam no menu “Painéis”.',
      'Em “Parâmetros da proposta”, preços e captações não são editados: eles ficam em Tabela de vendas.',
    ],
  },
  {
    data: '29/11/2026', titulo: 'PDF gerado a partir do Word', papeis: EQUIPE,
    itens: [
      'Contratos: ao enviar um ajuste só em Word, o sistema gera o PDF da nova versão sozinho. Assim dá para conferir, baixar tudo em um PDF e montar o envelope sem precisar salvar o PDF à mão.',
      'Documentos emitidos com modelo próprio em Word também ganham o PDF na emissão.',
      'Se a conversão falhar, o aviso diz qual documento ficou sem PDF; nesse caso, envie o PDF junto com o Word no ajuste.',
    ],
  },
  {
    data: '29/11/2026', titulo: 'Novos status no espelho', papeis: EQUIPE,
    itens: [
      'Ordem dos status: Disponível, Bloqueada, Reserva Técnica, Permuta, Reservada, Proposta enviada, Proposta aprovada, Confecção de contrato, Contrato em assinatura e Vendida.',
      'Ao enviar a proposta, a unidade já vai para “Proposta enviada” (laranja claro) e fica nela em análise, devolução, contraproposta ou recusa. Outra pasta não consegue enviar proposta para a mesma unidade.',
      'Aprovada, vai para “Proposta aprovada” (laranja escuro, antiga “Proposta recebida”) e fica até a Sec. Vendas iniciar o contrato.',
      'Contratos: botão “Iniciar confecção” na página do contrato. Conferir o pagamento ou emitir o primeiro documento também leva a unidade para “Confecção de contrato”.',
      'Envelope cancelado: a unidade volta para “Confecção de contrato”.',
      'Funil de vendas com as colunas Proposta enviada, Proposta aprovada e Confecção de contrato.',
    ],
  },
  {
    data: '29/11/2026', titulo: 'Premissas do espelho, contratos e relatórios', papeis: ['admin', 'vendas'],
    itens: [
      'Espelho: a unidade com proposta em análise, devolvida ou aprovada, contrato emitido ou envelope na D4Sign não volta para disponível, bloqueada ou permutante. A tela mostra o que impede; cancele antes a proposta ou o contrato.',
      'Cancelar proposta ou contrato não libera a unidade sozinho: quem libera é sempre o administrador ou a Sec. Vendas, pelo espelho.',
      'Contratos: botão “Cancelar contrato” (cliente desistiu) e filtro pela situação do contrato, incluindo os cancelados.',
      'Espelho: botão “Relatório de unidades” (planilha com status, pasta, proposta e etapa do contrato de cada unidade).',
      'Assinaturas: aba “Relatório de assinaturas”, com filtro por imobiliária, unidades e situação, e exportação.',
      'Fluxo consolidado: gráfico “Tabela × aprovado”, com o recebimento por período e o valor presente acumulado.',
      'Na proposta, a reserva mostra a pasta e avisa se não for a pasta escolhida; também aparecem outras propostas da unidade.',
      'A pasta aparece com os dois números nas listas: o da aprovação e o da criação, por exemplo “PA-004 (P-006)”.',
    ],
  },
  {
    data: '27/11/2026', titulo: 'Ajustes na proposta',
    itens: [
      'Proposta conjunta com unidades de tabelas diferentes: as séries iguais agora são somadas (antes apareciam repetidas).',
      'Campo “Nome da proposta”, que aparece na lista e entra na busca.',
      'A grade fica em ordem de data, com o financiamento sempre por último.',
      'Erro quando a série tem mais parcelas do que cabem até a entrega.',
      'Funil: a coluna da proposta aprovada passa a se chamar “Proposta aprovada”.',
      'Parâmetros da proposta: o administrador edita as tabelas de venda (séries, percentuais e início) e os meses da tabela e da entrega, e baixa a tabela de vendas em PDF.',
      'Análise: se a documentação da pasta não estiver aprovada, o quadro avisa e o botão “Aprovar” fica desligado até a pasta ser aprovada.',
    ],
  },
  {
    data: '26/11/2026', titulo: 'Intermediação Imobiliária no contrato', papeis: ['admin', 'vendas'],
    itens: [
      'Em Contratos, a Intermediação Imobiliária é emitida com os demais documentos e entra no envelope logo depois da Carta Proposta.',
      'Contratadas (imobiliária e coordenação), valores e parcelas saem da proposta aprovada; pela imobiliária assina o gestor.',
      'O Word dos documentos emitidos agora traz todos os quadros do PDF (unidade, pagamento e comissão).',
      'Contratos: botão “Baixar tudo em um PDF” junta os documentos e anexos na ordem do envelope, para conferir antes de assinar.',
    ],
  },
  {
    data: '26/11/2026', titulo: 'Contraproposta',
    itens: [
      'Na análise, “Devolver com contraproposta” libera a grade para a equipe alterar a proposta antes de devolver.',
      'O corretor vê a proposta original e a contraproposta (abas e quadro “O que mudou”) e pode aceitar com um clique: a proposta é aprovada na hora.',
    ],
  },
  {
    data: '26/11/2026', titulo: 'Proposta conjunta: várias unidades numa simulação só',
    itens: [
      'Na proposta, “Adicionar unidade” junta mais unidades para o mesmo cliente: a simulação é feita sobre o total.',
      'Ao salvar, cada unidade vira a sua proposta, com as parcelas divididas pelo preço de tabela de cada uma.',
      'As propostas do conjunto são enviadas e analisadas juntas; as abas mostram a visão conjunta ou cada unidade sozinha.',
    ],
  },
  {
    data: '25/11/2026', titulo: 'Espelho em 3D',
    itens: [
      'No Espelho, o botão “3D” mostra o prédio em três dimensões — o modelo real da fachada do Duo Haus —, com cada apartamento na cor do status, em tempo real. Arraste para girar, use a roda (ou dois dedos) para aproximar, passe o mouse para ver os dados e clique para abrir a unidade. “Fachada” volta para a visão de antes; o navegador lembra a escolha.',
      'Na legenda, clique num status para destacar só essas unidades.',
    ],
  },
  {
    data: '25/11/2026', titulo: 'Contrato na minuta r02 do jurídico', papeis: EQUIPE,
    itens: [
      'Quadro Resumo e Normas Contratuais seguem a revisão r02: cláusulas novas (índices, tributação, LGPD, assinatura eletrônica, declarações do comprador), vaga rotativa no item 3 e aceites do comprador depois das cláusulas 6, 7 e 10.6 do Quadro Resumo e da cláusula 3 das Normas, com as assinaturas da D4Sign nas linhas.',
    ],
  },
  {
    data: '23/11/2026', titulo: 'Contrato por unidade', papeis: EQUIPE,
    itens: [
      'Cliente com mais de uma unidade na mesma pasta: cada unidade tem sua própria situação, conferência do fluxo de pagamento e comissão, documentos e envelope de assinatura. A conferência das partes (comprador e cônjuge) vale para todas as unidades da pasta.',
      'Dá para emitir com dados do empreendimento pendentes: eles saem em branco no documento, para completar no Word.',
      'Carta Proposta como o contrato: o sinal aparece líquido para a vendedora e a intermediação vem separada, com preço do imóvel + intermediação = total da proposta.',
      'Envelope: a assinatura da VENDEDORA cai na linha da SPE, e as assinaturas ficam logo acima da linha, sem cobrir o nome impresso.',
    ],
  },
  {
    data: '23/11/2026', titulo: 'Comissão com coordenação de vendas e contrato na minuta final',
    itens: [
      'A comissão passa a ter duas partes: imobiliária (5%) e coordenação de vendas (0,5%), pagas com 70% de cada parcela do sinal. A coordenação recebe primeiro, em 2 parcelas (0,25% + 0,25%); a equipe pode mudar para 1 ou 3 parcelas na proposta.',
      'O sinal mínimo para cobrir a comissão passa a ser 7,86% do valor.',
      'Quadro Resumo e Normas Contratuais seguem a minuta final do Duo Haus, com a qualificação do comprador em quadro e a comissão com as duas partes no item 9.3 (forma: conforme contrato de intermediação).',
      'No contrato, o sinal sai líquido para a vendedora (já sem a comissão, que o comprador paga direto aos intermediários) e o preço do item 4 também é líquido.',
      'A data base da correção (item 4.3.4) é sempre o dia 01 do mês da data do contrato. Para uma exceção, baixe o Word e ajuste.',
      'O item 3 traz unidade, área total e área privativa; o 3.1 descreve o direito de uso de uma vaga rotativa na garagem coletiva.',
      'Coordenação de vendas em Dados para contrato (razão social, CNPJ e quem assina): a empresa entra na linha da comissão do item 9.3 e quem assina entra sozinho no envelope, como “Coordenação de vendas”, para assinar a intermediação.',
    ],
  },
  {
    data: '23/11/2026', titulo: 'Espelho acompanha o envelope de assinatura', papeis: EQUIPE,
    itens: [
      'Ao enviar o envelope, a unidade passa sozinha para “Contrato em assinatura” no espelho; quando todos assinam, vira “Vendida”; se o envelope for cancelado, volta para “Proposta recebida”.',
      'Na lista de Contratos, a situação mostra “Envelope montado”, “Contrato enviado” e “Contrato assinado”.',
      'Botão “Atualizar status” no painel de Assinaturas: consulta a D4Sign para todos os envelopes em assinatura de uma vez.',
    ],
  },
  {
    data: '23/11/2026', titulo: 'Painel de assinaturas', papeis: ['admin', 'vendas'],
    itens: ['Menu “Assinaturas”: todos os envelopes em colunas por etapa (comprador, imobiliária, incorporadora, testemunhas, assinado), com quem falta e há quantos dias está parado.'],
  },
  {
    data: '23/11/2026', titulo: 'Assinaturas no lugar certo', papeis: ['admin', 'vendas'],
    itens: [
      'Na D4Sign, cada assinatura vai para a linha com o nome do assinante no Quadro Resumo, nas Normas e na Carta Proposta.',
      'Envelope num PDF só, na ordem Carta Proposta, Intermediação, Quadro Resumo, Normas e demais, com o nome “unidade - empreendimento - cliente”.',
    ],
  },
  {
    data: '22/11/2026', titulo: 'Cliente desistiu e devolução de Pix',
    itens: [
      'Botão “Cliente desistiu” na pasta, com motivo.',
      'Com Pix cadastrado, a pasta vai para “Devolução de Pix”; sem Pix, fica “Cliente cancelado”.',
    ],
  },
  {
    data: '22/11/2026', titulo: 'Fluxo consolidado', papeis: ['admin'],
    itens: ['Fluxo mensal das propostas aprovadas, com a comissão abatida, filtros, estatísticas e exportação.'],
  },
  {
    data: '21/11/2026', titulo: 'Pastas de empresa: 2º representante e estado civil',
    itens: [
      'Pasta de pessoa jurídica pede o comprovante de estado civil do representante.',
      'Botão “+ Adicionar 2º representante”, com dados e documentos próprios.',
      'Os dois representantes entram na leitura com IA, no Quadro Resumo, na Carta Proposta e no envelope de assinatura.',
    ],
  },
  {
    data: '21/11/2026', titulo: 'Propostas: busca, ajuste nominal e resumo',
    itens: [
      'Busca na lista de propostas por unidade, cliente, imobiliária, corretor ou código.',
      '“Ajustar para”: zerar o PV ou zerar o valor nominal da tabela.',
      'Comparativo com diferença em R$, desconto nominal e em valor presente, e captação até as chaves (tabela × proposta).',
      'Resumo da proposta em PDF ou Word, sem campos em branco e sem assinaturas.',
    ],
  },
  {
    data: '21/11/2026', titulo: 'Reserva, parâmetros e data do contrato', papeis: ['admin', 'vendas'],
    itens: [
      'Espelho: “Reservar e simular proposta” reserva e abre a proposta com a unidade e a pasta.',
      'Administrador: “Parâmetros da proposta” para dias de vencimento e alçadas de aprovação.',
      'Contratos: data do contrato (hoje ou outra) aplicada a todos os documentos; Carta Proposta também em Word.',
    ],
  },
  {
    data: '21/11/2026', titulo: 'Vários empreendimentos',
    itens: [
      'Tela “Empreendimentos” com o cartão de cada lançamento: clique em “Entrar” para trabalhar nele; “Todos os empreendimentos” volta para a lista.',
      'Pastas, fila de escolha, propostas, contratos, leads e Pix passam a ser separados por empreendimento.',
      'Meeting: número de presença a partir de 1 e botão “Sorteio” para o telão.',
    ],
  },
  {
    data: '21/11/2026', titulo: 'Tabela de vendas com versões', papeis: ['admin', 'vendas'],
    itens: [
      'Arquivo base para preencher preços e captação de cada unidade, até 3 captações por tabela e reajuste em todas ou em parte das unidades.',
      'Duas tabelas ao mesmo tempo: a nova fica agendada (ou é ativada na hora) e a antiga continua valendo até a virada.',
    ],
  },
  {
    data: '21/11/2026', titulo: 'Manual do sistema',
    itens: ['Manual dentro do sistema, com o conteúdo de cada módulo para o seu perfil e espaço para vídeos explicativos.'],
  },
  {
    data: '20/11/2026', titulo: 'Leads das campanhas',
    itens: [
      'Leads do Meta chegam pela planilha e são distribuídos por rodízio (cota por imobiliária e lista de corretores).',
      'Prazo para assumir, funil de atendimento, motivos de perda e conversão em pasta.',
    ],
  },
  {
    data: '20/11/2026', titulo: 'Contratos e assinatura em envelope único', papeis: EQUIPE,
    itens: [
      'Emissão do Quadro Resumo, das Normas e da Carta Proposta a partir da proposta aprovada.',
      'Envelope único por venda na D4Sign, com os documentos fixos do empreendimento.',
      'Modelos em Word com marcadores, enviados pelo administrador.',
    ],
  },
  {
    data: '19/11/2026', titulo: 'Pastas: regime de bens e comprador pessoa jurídica',
    itens: [
      'Casado em separação total ou obrigatória de bens pode seguir sem o cônjuge no contrato.',
      'Pastas para empresas (pessoa jurídica), com documentos próprios.',
    ],
  },
];

export const CAPITULOS: Capitulo[] = [
  // =========================================================================
  {
    id: 'primeiros-passos', modulo: 'geral', titulo: 'Primeiros passos', papeis: [...TODOS, 'recepcao'],
    resumo: 'Como entrar no sistema, criar a sua senha, completar o cadastro e se orientar pelo menu.',
    blocos: [
      {
        titulo: 'Primeiro acesso',
        passos: [
          'Abra o endereço do sistema e entre com o e-mail e a senha provisória que você recebeu.',
          'O sistema pede para você criar uma senha própria, com pelo menos 8 caracteres. Senhas muito fracas ou que já vazaram na internet são recusadas.',
          'Pronto: a partir daí, use sempre o seu e-mail e a senha que você criou.',
        ],
        atencao: 'A senha provisória aparece uma única vez para quem criou o seu acesso. Se você perdeu, peça uma nova para quem criou o login (Sec. Vendas, administrador ou o gestor da sua imobiliária).',
      },
      {
        titulo: 'Completar o cadastro', papeis: PARCEIROS,
        texto: 'No primeiro acesso, imobiliárias e corretores preenchem nome completo, CPF e CRECI. A imobiliária informa também o CNPJ e o CRECI PJ. Esses dados entram nos documentos da venda (por exemplo, a comissão no contrato), então preencha com cuidado. Enquanto faltar algum dado, o sistema mostra essa tela antes de liberar o painel.',
      },
      {
        titulo: 'Esqueci a senha',
        passos: [
          'Na tela de login, clique em “Esqueci minha senha”.',
          'Informe o e-mail do seu login. Chega um link para criar uma nova senha, válido por 1 hora.',
          'Não chegou? Veja as pastas de spam e promoções antes de pedir de novo.',
        ],
      },
      {
        titulo: 'Menu e uso no celular',
        itens: [
          'No computador, o menu fica à esquerda. No celular, abra pelo ícone de menu no topo.',
          'Você só vê os módulos liberados para o seu perfil. Se algo que você espera ver não aparece, fale com a equipe de vendas.',
          'Por segurança, a sessão se encerra sozinha depois de 60 minutos sem uso.',
          'Depois de uma atualização do sistema, a página se recarrega sozinha se for preciso.',
        ],
      },
      {
        titulo: 'Este manual',
        texto: 'O manual mostra só o que vale para o seu perfil e para os módulos ligados. Ele é atualizado a cada recurso novo; veja o que mudou em “Novidades”. Os capítulos com vídeo mostram o player no topo.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'empreendimentos', modulo: 'geral', titulo: 'Empreendimentos', papeis: TODOS,
    resumo: 'A lista de lançamentos em que você trabalha. Tudo o que aparece no painel é do empreendimento em que você entrou.',
    responsabilidades: {
      admin: ['Cadastrar e montar cada empreendimento pelo assistente (unidades ou lotes, tabela, implantação) e só ativar quando estiver conferido.', 'Bloquear imobiliárias que não participam do empreendimento.'],
    },
    blocos: [
      {
        titulo: 'Entrar em um empreendimento',
        passos: [
          'Depois do login aparece a tela “Empreendimentos”, com o cartão de cada lançamento.',
          'Clique em “Entrar” no cartão (ou na fachada).',
          'Espelho, pastas, propostas, leads e os demais módulos passam a mostrar só esse empreendimento.',
          'Para trocar, clique em “Todos os empreendimentos”, no alto do menu.',
        ],
        dica: 'Cada aba do navegador pode ficar em um empreendimento diferente: o endereço da página traz o nome dele.',
      },
      {
        titulo: 'Loteamento: quadras e implantação',
        passos: [
          'Em empreendimento horizontal, o Espelho mostra os lotes por quadra. Cada cartão traz o número do lote e a área, na cor do status.',
          'Clique em “Implantação” para ver os lotes como pontos coloridos sobre a imagem do projeto. Use o zoom (lupas) para aproximar e a régua “Pontos” para aumentar ou diminuir as bolinhas (pequenas, elas ficam sem o número; o tamanho fica guardado no seu navegador).',
          'A equipe clica no lote (no cartão ou no ponto) para mudar o status, como no espelho do prédio.',
        ],
      },
      {
        titulo: 'Criar um empreendimento', papeis: ['admin'],
        passos: [
          'Em Empreendimentos, clique em “Novo empreendimento”.',
          'Preencha nome, endereço curto, sigla (usada nos códigos das pastas, ex.: DH-P-001), fase, cidade e o tipo: Vertical (prédio) ou Horizontal (loteamento).',
          'Clique em “Criar empreendimento”. Ele nasce em preparação (só a equipe vê) e abre o assistente “Montar empreendimento”.',
          'Para tirar uma imobiliária de um empreendimento, use “Acessos” na mesma tela.',
        ],
      },
      {
        titulo: 'Montar empreendimento (assistente)', papeis: ['admin'],
        passos: [
          'Abra pelo menu “Montar empreendimento” ou pelo botão “Montar” na lista de empreendimentos. As etapas concluídas ganham um ✓.',
          '1. Dados: nome, sigla, cidade, tipo, fase e foto do card. Clique em “Salvar dados”.',
          '2. Unidades. Prédio: informe primeiro e último andar, unidades por andar, área e tipologia de cada final e clique em “Criar unidades”. Loteamento: clique em “Baixar modelo”, preencha quadra, lote, área e classificação (frente, fundos, esquina e status inicial são opcionais) e use “Enviar planilha”. Se houver erro, nada é gravado e a lista aparece na tela.',
          '3. Tabela de vendas. Loteamento: clique em “Criar tabela”, informe o R$/m² de cada classificação, o fator de ajuste e o plano (sinal %, vezes do sinal e mensais), clique em “Calcular preços” e depois em “Ativar tabela agora”. Prédio: use a tela Tabela de vendas (arquivo base).',
          'Ainda na etapa 3 (loteamento), em “Planos de pagamento”: cada plano tem nome, desconto, sinal (% e até quantas vezes), séries do saldo (mensais, semestrais ou anuais, % do saldo e número máximo de parcelas), saldo sem juros ou pela Tabela Price (juros ao mês e, se marcado, juros durante o sinal) e o índice de correção. Clique em “Salvar planos”; vale para as próximas propostas.',
          '4. Implantação (loteamento): envie a imagem do projeto. O lote da vez aparece em “Marque: QD 01 · LT 01”; clique no centro dele na imagem e o sistema passa para o próximo. “Pular” deixa para depois, “Desfazer” tira o último ponto e a lista permite refazer qualquer lote.',
          '5. Comercial e equipe: atalhos para logo e módulos, dados comerciais (comissão, entrega, vendedora), acessos das imobiliárias e alçadas da proposta.',
          '6. Revisão e ativação: confira lotes ou unidades, VGV de tabela e pendências, e clique em “Ativar empreendimento”. Só ativa com unidades e tabela vigente.',
        ],
        dica: 'Enviar a planilha de lotes de novo atualiza área, medidas e classificação; o status de quem já existe segue pelo espelho.',
      },
      {
        titulo: 'Estrutura do prédio (pavimentos e lazer)', papeis: ['admin'],
        passos: [
          'Entre no empreendimento e abra Cadastros › Empreendimentos. No cartão “Estrutura do prédio”, clique em “Definir a estrutura do prédio”.',
          'Informe quantos “Subsolos”, se há “Térreo”, quantos “Mezaninos” e quantos “Pavimentos de garagem”.',
          'Em “Pavimentos inteiros de lazer”, clique em “Pavimento de lazer”, escreva o nome (ex.: Rooftop) e escolha “Acima das unidades (cobertura)” ou “Abaixo das unidades”.',
          'Em “Andares com lazer parcial”, clique em “Andar com lazer parcial” e informe o andar e quantas unidades ele tem. As posições sem unidade aparecem como “Lazer”.',
          'Confira a ordem no fim do cartão (“No espelho, de cima para baixo”) e clique em “Salvar alterações”. “Voltar ao desenho padrão” desfaz a estrutura.',
        ],
        dica: 'A estrutura muda só o desenho do espelho. Para incluir ou tirar unidades, use a etapa Unidades do assistente ou a gestão de estoque.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'inicio', modulo: 'inicio', titulo: 'Início (painel da equipe)', papeis: EQUIPE,
    resumo: 'Resumo do dia: unidades por status, pastas, atalhos e as últimas movimentações do espelho.',
    blocos: [
      {
        titulo: 'O que aparece',
        itens: [
          'Unidades: total por status (disponível, reservada, proposta recebida, contrato em assinatura, vendida, bloqueada, permutante), com a barra de distribuição e as reservas e vendas dos últimos 7 dias.',
          'Pastas de compradores: quantas foram submetidas, quantas estão em análise e quantas ainda estão em preparação nas imobiliárias.',
          'Atalhos para o espelho, as pastas e o Modo TV.',
          'Últimas movimentações: cada mudança de status no espelho, com quem fez e quando.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'espelho', modulo: 'espelho', titulo: 'Espelho de unidades', papeis: TODOS,
    resumo: 'A disponibilidade das unidades em tempo real, andar por andar.',
    responsabilidades: {
      vendas: ['Manter o status das unidades sempre atualizado: cada reserva, proposta, contrato e venda passa pelo espelho (ou pelo funil, que atualiza o espelho).'],
      admin: ['Definir quem vê o espelho (módulo “Espelho para imobiliárias e corretores”) e acompanhar as movimentações.'],
      imobiliaria: ['Consultar a disponibilidade antes de oferecer uma unidade.'],
      corretor: ['Consultar a disponibilidade antes de oferecer uma unidade.'],
    },
    blocos: [
      {
        titulo: 'Últimas alterações', papeis: EQUIPE,
        texto: 'A lista das últimas mudanças de status começa recolhida, para o espelho usar a tela toda. Clique na aba “Últimas alterações” à direita para abrir e em “recolher” para fechar.',
        dica: 'Ao passar o mouse sobre uma unidade em negociação, a dica mostra também o cliente (na PJ, a empresa) e a imobiliária. Para o administrador, mostra ainda a observação da última mudança de status (“Obs.: …”).',
      },
      {
        titulo: 'Status das unidades', papeis: EQUIPE,
        itens: [
          'Disponível: livre para venda.',
          'Bloqueada: fora de venda (decisão da incorporadora).',
          'Reserva Técnica: fora de venda, guardada pela incorporadora (como Bloqueada). Não entra em proposta e conta no estoque da Gestão do Empreendimento.',
          'Permuta: unidade dada em permuta (por exemplo, ao dono do terreno).',
          'Reserva técnica: unidade guardada pela incorporadora (reserva técnica). Funciona como Bloqueada: fica fora da venda, da simulação dos parceiros, das reservas e do funil.',
          'Reservada: segurada para um cliente com pasta de documentação aprovada.',
          'Proposta enviada (laranja claro): a proposta foi enviada e está em análise, devolvida para ajuste, com contraproposta ou recusada. O sistema muda sozinho no envio.',
          'Proposta aprovada (laranja escuro): proposta aprovada, com valor e PV registrados. Fica assim até a Sec. Vendas iniciar o contrato.',
          'Confecção de contrato: a Sec. Vendas iniciou o contrato (botão “Iniciar confecção”, conferência do pagamento ou primeira emissão).',
          'Contrato em assinatura: envelope enviado para assinatura na D4Sign (o sistema muda sozinho ao enviar; ao assinarem todos, vira Vendida).',
          'Vendida: contrato assinado.',
        ],
      },
      {
        titulo: 'Mudar o status de uma unidade', papeis: EQUIPE,
        passos: [
          'Clique (ou toque) na unidade. Aparecem área, tipologia, status atual e, se houver, a negociação (imobiliária, corretor, cliente, valor e PV).',
          'Escolha o novo status.',
          'Para reservar, proposta, contrato ou vendida, escolha a pasta do cliente. Só aparecem pastas com documentação aprovada.',
          'Para “Proposta aprovada”, informe o valor da venda e o PV aprovado.',
          'Ao reservar, você pode clicar em “Reservar e simular proposta”: a unidade fica reservada e a proposta abre já com a unidade e a pasta escolhida (aparece quando o módulo de Propostas está liberado).',
          'Para desfazer uma negociação (voltar a disponível, bloquear ou permutar), o motivo é obrigatório. Se a unidade tiver proposta em análise, devolvida ou aprovada, contrato emitido ou envelope na D4Sign, a tela mostra o que impede e não deixa salvar: cancele antes a proposta (em Propostas) ou o contrato (em Contratos › “Cancelar contrato”). Cancelar não libera a unidade sozinho: depois, volte aqui e libere.',
          'Com a unidade reservada (ou com proposta enviada) e sem proposta em andamento, o botão “Simular proposta” abre a proposta já com a unidade e a pasta da reserva. Se a unidade já tem proposta, aparece “Abrir proposta” (com o código e a situação); com a proposta aprovada, aparece também “Abrir contrato”.',
          'No topo do espelho: “Relatório gerencial (PDF)” traz os indicadores (vendidas, em negociação, disponíveis, VGV vendido e em negociação), o resumo por status, o mapa por andar colorido, o quadro por imobiliária e a lista das unidades em negociação e vendidas. “Planilha (CSV)” traz todas as unidades com status, pasta, cliente, imobiliária, proposta e etapa do contrato, para abrir no Excel.',
          'Confirme. A mudança aparece na hora para todos e fica no histórico da unidade.',
        ],
        atencao: 'Se outra pessoa alterou a mesma unidade enquanto a janela estava aberta, o sistema avisa e não salva. Feche, confira o status atual e faça de novo.',
        dica: 'Com o módulo de Propostas, o espelho anda sozinho: envio → “Proposta enviada”; aprovação → “Proposta aprovada”; início do contrato → “Confecção de contrato”; envelope enviado → “Contrato em assinatura”; todos assinaram → “Vendida”.',
      },
      {
        titulo: 'Regras de vínculo', papeis: EQUIPE,
        itens: [
          'Cada unidade em negociação fica ligada a uma única pasta.',
          'Um cliente pode comprar mais de uma unidade: reserve cada unidade no espelho com a mesma pasta.',
          'Para trocar o cliente de uma unidade, libere a unidade antes.',
        ],
      },
      {
        titulo: 'O que você vê', papeis: PARCEIROS,
        texto: 'Para imobiliárias e corretores, o espelho mostra só “Disponível” ou “Vendida” (qualquer negociação em andamento aparece como vendida). As unidades que acabaram de mudar ficam destacadas por alguns instantes. Para reservar uma unidade, fale com a Sec. Vendas ou siga pelo módulo de Propostas, se estiver liberado.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'tv', modulo: 'tv', titulo: 'Modo TV', papeis: EQUIPE,
    resumo: 'Espelho em tela cheia para as TVs do plantão e do stand.',
    blocos: [
      {
        titulo: 'Como usar',
        passos: [
          'No menu, clique em “Modo TV” (ou abra o endereço /tv na TV).',
          'Deixe a página aberta em tela cheia. Ela se atualiza sozinha a cada mudança no espelho.',
        ],
        dica: 'O Modo TV mostra só disponível e vendida, como o espelho dos parceiros, sem o contador de unidades por status. Ele pode ser desligado em Empreendimento → Módulos.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'pastas', modulo: 'pastas', titulo: 'Pastas de compradores', papeis: TODOS,
    resumo: 'A documentação de cada comprador, do cadastro à aprovação pelo incorporador. Sem pasta aprovada não há reserva.',
    responsabilidades: {
      corretor: [
        'Criar a pasta do seu cliente com os dados corretos e anexar todos os documentos obrigatórios.',
        'Corrigir rapidamente os documentos recusados.',
        'Submeter a pasta ao incorporador quando estiver completa.',
      ],
      imobiliaria: [
        'Acompanhar as pastas de todos os corretores da imobiliária e garantir que sejam submetidas completas.',
        'Definir o corretor responsável por cada pasta.',
      ],
      vendas: [
        'Analisar cada documento (em análise, aprovado ou recusado com motivo) assim que a pasta for submetida.',
        'Acompanhar as pendências de correção até a aprovação.',
      ],
      admin: ['Acompanhar o volume e a qualidade das pastas por imobiliária e decidir sobre exceções.'],
    },
    blocos: [
      {
        titulo: 'Situações da pasta',
        itens: [
          'Incompleta: faltam dados ou documentos obrigatórios.',
          'Pronta para submeter: tudo anexado; falta enviar ao incorporador.',
          'Aguardando análise: submetida, com o código de aprovação (PA), esperando a equipe.',
          'Em análise: a equipe está conferindo os documentos.',
          'Pendente de correção: algum documento foi recusado; veja o motivo e envie outro.',
          'Documentação aprovada: pode reservar unidade e seguir para proposta e contrato.',
        ],
      },
      {
        titulo: 'Criar uma pasta', papeis: [...PARCEIROS, ...EQUIPE],
        passos: [
          'Em Pastas, clique em “Nova pasta”.',
          'Escolha se o comprador é pessoa física ou pessoa jurídica (empresa).',
          'Pessoa física: nome completo, CPF, nascimento, telefone, e-mail, profissão e estado civil. Se casado ou em união estável, informe o regime de bens.',
          'Pessoa jurídica: razão social, CNPJ e os dados do representante legal (quem assina pela empresa), com o estado civil dele.',
          'Se a empresa assina com dois representantes, clique em “+ Adicionar 2º representante” e preencha nome, CPF, profissão e estado civil (telefone e e-mail são opcionais). Para tirar, use “Remover” e salve.',
          'Clique em “Criar pasta e seguir para os documentos”.',
        ],
        dica: 'Pasta criada a partir de um lead (módulo Leads) já vem com nome, telefone e e-mail preenchidos.',
      },
      {
        titulo: 'Cônjuge e regime de bens',
        itens: [
          'Casado ou em união estável: em regra, o cônjuge também assina e precisa dos dados e documentos dele.',
          'Separação total ou obrigatória de bens: o sistema pergunta se o cônjuge também assina. Respondendo “Não, só o comprador”, os documentos do cônjuge deixam de ser obrigatórios.',
          'Sem o regime de bens informado, a pasta não pode ser submetida.',
          'Pessoa jurídica: o cônjuge do representante não é informado nem assina. Basta o “Comprovante de estado civil” de cada representante (certidão de nascimento, casamento, averbação de divórcio ou óbito, ou escritura de união estável), que serve só para qualificá-lo no contrato.',
        ],
      },
      {
        titulo: 'Documentos',
        passos: [
          'Na pasta, cada documento aparece com a etiqueta Obrigatório ou Opcional (a lista muda conforme estado civil e tipo de comprador).',
          'Pessoa jurídica: aparecem os documentos da empresa e do representante e, se houver 2º representante, o bloco “Documentos do 2º representante” (RG ou CNH, comprovante de endereço e comprovante de estado civil).',
          'Clique em “Enviar arquivo” e escolha o arquivo: PDF, JPG, PNG ou HEIC, até 15 MB.',
          'Documento recusado mostra o motivo. Envie um arquivo novo no lugar.',
        ],
        atencao: 'Documentos em análise ou aprovados não podem ser substituídos. Os arquivos ficam em armazenamento privado e só abrem para quem tem acesso à pasta.',
      },
      {
        titulo: 'Pix do sinal',
        itens: [
          'Modo “comprovante”: anexe o comprovante do Pix do sinal como um documento da pasta.',
          'Modo “Pix gerado pelo sistema” (quando ligado pelo administrador): a pasta mostra o QR Code e o “copia e cola”. Assim que o pagamento é confirmado, o recibo entra na pasta sozinho.',
          'O Pix do sinal hoje é opcional: aparece como “Opcional” na lista de documentos e a pasta pode ser submetida ao incorporador sem ele. Se houver Pix, anexe normalmente. O administrador volta a exigir em Empreendimento › Sinal via Pix na pasta › “Exigir o Pix para submeter a pasta”.',
        ],
      },
      {
        titulo: 'Submeter ao incorporador', papeis: [...PARCEIROS, ...EQUIPE],
        passos: [
          'Com todos os obrigatórios anexados, a pasta fica “Pronta para submeter”.',
          'Clique em “Submeter ao incorporador” e confirme.',
          'A pasta recebe o código de aprovação (PA) e vai para a análise da equipe.',
        ],
        atencao: 'Depois de submetida, a imobiliária e o corretor não editam mais os dados do comprador; só substituem documentos recusados. Para corrigir um dado, fale com a Sec. Vendas.',
      },
      {
        titulo: 'Aprovar sem Pix', papeis: ['admin'],
        passos: [
          'Abra a pasta. No quadro “Aprovar sem Pix”, clique em “Aprovar sem Pix”.',
          'Escreva o motivo (por exemplo, sinal pago por transferência) e clique em “Confirmar aprovação”. Confirme.',
          'A pasta fica “Aprovada sem Pix”, recebe o código de aprovação (PA) se ainda não tinha e já pode reservar, receber proposta e seguir para o contrato, sem passar pela submissão e pela análise.',
          'Quando o Pix e os documentos estiverem aprovados, a pasta passa a “Aprovada” sozinha. Para voltar atrás, use “Desfazer” (antes, libere as unidades da pasta).',
        ],
      },
      {
        titulo: 'Reservas, propostas e contratos da pasta', papeis: [...PARCEIROS, ...EQUIPE],
        texto: 'No topo da pasta, as guias “Reservas”, “Propostas” e “Contratos” mostram tudo o que está ligado a ela: as unidades reservadas (e as reservas encerradas, com o motivo), as propostas com a situação e o botão “Abrir”, e, para a equipe, os documentos do contrato e a etapa da assinatura de cada proposta aprovada. O número ao lado de cada guia conta só o que está ativo.',
      },
      {
        titulo: 'Cliente desistiu', papeis: [...PARCEIROS, ...EQUIPE],
        passos: [
          'Abra a pasta e clique em “Cliente desistiu”.',
          'Escreva o motivo da desistência e clique em “Registrar desistência”. Confirme.',
          'Se a pasta tinha Pix cadastrado (comprovante anexado ou Pix pago pelo sistema), ela vai para “Devolução de Pix”. Sem Pix, fica como “Cliente cancelado”.',
          'A pasta deixa de receber documentos e sai do funil.',
        ],
        atencao: 'Se a pasta tem unidade em negociação no espelho, libere a unidade primeiro. O Pix é devolvido em até 48 horas depois da desistência.',
      },
      {
        titulo: 'Devolução de Pix', papeis: EQUIPE,
        passos: [
          'Em Pastas, filtre o status “Devolução de Pix” (o Início mostra quantas estão na fila).',
          'Devolva o Pix ao cliente pelo banco.',
          'Abra a pasta, escreva uma observação se quiser (por exemplo, a data da devolução) e clique em “Pix devolvido: mover para Cliente cancelado”.',
        ],
      },
      {
        titulo: 'Corretor responsável', papeis: ['imobiliaria', ...EQUIPE],
        texto: 'Na pasta, escolha o corretor que acompanha a venda. Ele passa a ver a pasta, o funil e o andamento das unidades daquela venda. A imobiliária vê as pastas de todos os seus corretores.',
      },
      {
        titulo: 'Alterar a imobiliária da pasta', papeis: EQUIPE,
        passos: [
          'Abra a pasta e clique em “Alterar imobiliária”, ao lado do nome da imobiliária atual.',
          'Escolha a nova imobiliária e, se quiser, o corretor responsável dela; informe o motivo (opcional) e clique em “Alterar imobiliária”.',
          'A reserva no espelho e as propostas em andamento (rascunho, em análise, devolvidas e aprovadas) passam para a nova imobiliária. Documentos de contrato já emitidos precisam ser emitidos de novo.',
        ],
        atencao: 'Com contrato em assinatura ou assinado, a troca é bloqueada: cancele o envelope antes.',
      },
      {
        titulo: 'Dados do comprador sempre iguais', papeis: EQUIPE,
        texto: 'O cadastro da pasta e os dados conferidos do contrato andam juntos: mudou nome, CPF, nascimento, profissão, telefone, e-mail, estado civil, regime de bens ou cônjuge na pasta, os dados do contrato são atualizados (RG, endereço e o resto da conferência continuam); corrigiu na conferência do contrato, a pasta é atualizada. O nome do cliente na reserva do espelho acompanha. Documentos já emitidos não mudam: emita de novo se precisar.',
      },
      {
        titulo: 'O que o corretor vê', papeis: ['corretor'],
        texto: 'Você vê as pastas que criou e as que a imobiliária atribuiu a você. O resumo por corretor e a exportação ficam com a imobiliária.',
      },
      {
        titulo: 'Analisar documentos', papeis: EQUIPE,
        passos: [
          'Na aba “Submetidas ao incorporador”, abra a pasta.',
          'Para cada documento, use “Em análise”, “Aprovar” ou “Recusar”. Na recusa, o motivo é obrigatório e aparece para a imobiliária e o corretor.',
          'Quando todos os obrigatórios estiverem aprovados, a pasta fica “Documentação aprovada” e já pode reservar no espelho.',
          'Use “Baixar todos (.zip)” para levar os documentos ao incorporador ou ao banco.',
        ],
        dica: 'No filtro de status, marque um ou mais status (nenhum marcado = todos); “Limpar (todos)” desmarca tudo. A aba “Todas as pastas” mostra as pastas ativas, inclusive o que ainda está em preparação nas imobiliárias; as canceladas e as que aguardam devolução do Pix ficam na aba “Pasta cancelada e devolução Pix”. O “Resumo por imobiliária” e o “Exportar planilha” respeitam os filtros da tela.',
      },
      {
        titulo: 'Resumo e exportação', papeis: ['imobiliaria'],
        texto: 'Use “Resumo por corretor” para ver quantas pastas cada um tem em cada situação, e “Exportar planilha” para baixar a lista filtrada.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'funil', modulo: 'funil', titulo: 'Funil de vendas', papeis: TODOS,
    resumo: 'Cada venda em um quadro por etapa, da pasta aprovada ao contrato assinado. O espelho acompanha as mudanças.',
    responsabilidades: {
      vendas: ['Mover cada venda de etapa assim que ela avança, para o espelho e os relatórios ficarem corretos.'],
      imobiliaria: ['Acompanhar o andamento das vendas da imobiliária.'],
      corretor: ['Acompanhar o andamento das suas vendas.'],
    },
    blocos: [
      {
        titulo: 'Etapas',
        itens: [
          'Pasta aprovada: documentação aprovada, ainda sem unidade.',
          'Reserva: unidade reservada (espelho: Reservada).',
          'Proposta enviada: proposta em análise, devolvida ou com contraproposta (espelho: Proposta enviada).',
          'Proposta aprovada: aguardando a Sec. Vendas iniciar o contrato (espelho: Proposta aprovada).',
          'Confecção de contrato: contrato sendo preparado (espelho: Confecção de contrato).',
          'Contrato em assinatura (espelho: Contrato em assinatura).',
          'Assinado / Vendido (espelho: Vendida).',
          'De “Proposta aprovada” em diante, o topo da coluna mostra o VGV da etapa: a soma do valor das propostas aprovadas das unidades na coluna. Ele acompanha o filtro de imobiliária e a busca; passe o mouse para ver o valor exato.',
        ],
      },
      {
        titulo: 'Mover uma venda', papeis: EQUIPE,
        passos: [
          'Arraste o card para a nova etapa.',
          'Saindo de “Pasta aprovada”, escolha a unidade. O sistema confere se ela está livre.',
          'Para desfazer, use “Liberar unidade” no card. A unidade volta para disponível no espelho.',
        ],
        dica: 'Cada unidade em negociação é um card. Para outra unidade do mesmo cliente, reserve pelo espelho.',
      },
      {
        titulo: 'Somente leitura', papeis: PARCEIROS,
        texto: 'Você acompanha as suas negociações, mas as mudanças de etapa são feitas pela equipe de vendas.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'propostas', modulo: 'propostas', titulo: 'Propostas', papeis: TODOS,
    resumo: 'A proposta montada sobre a tabela de vendas, com PV, comissão, aprovação por alçada e resumo da proposta em PDF ou Word.',
    responsabilidades: {
      corretor: ['Montar a proposta com o fluxo combinado com o cliente, vincular a pasta e enviar para análise.', 'Ajustar e reenviar as propostas devolvidas; levar as contrapropostas ao cliente e aceitar só com o ok dele.'],
      imobiliaria: ['Acompanhar as propostas dos seus corretores e montar propostas quando necessário.'],
      vendas: ['Analisar as propostas na sua alçada: aprovar, devolver para ajuste ou recusar, sempre com o motivo.'],
      admin: ['Analisar as propostas abaixo da alçada da Sec. Vendas e acompanhar os descontos concedidos.', 'Manter os parâmetros da proposta: dias de vencimento e alçadas de aprovação.'],
    },
    blocos: [
      {
        titulo: 'Tabela de vendas em PDF', papeis: TODOS,
        passos: [
          'No menu, clique em “Tabela de vendas”. A tela mostra cada tabela com as parcelas e quantas unidades estão disponíveis.',
          'Clique em “Baixar PDF” para todas as unidades, ou em “PDF das disponíveis” para deixar de fora as já negociadas.',
          'Imobiliárias e corretores só veem o menu “Tabela de vendas” quando o administrador liga “Tabela de vendas para imobiliárias e corretores” em Empreendimento › Módulos.',
          'No fim do PDF saem as observações: correção pelo INCC-DI/FGV até o habite-se, condições no contrato, valores em reais, comissão do corretor sem devolução (art. 722 do Código Civil), valores sujeitos a alteração e o registro do empreendimento (R.03/M.122.224).',
          'Sai uma página por tabela, com o valor de cada parcela por unidade, pronta para mandar ao cliente.',
        ],
      },
      {
        titulo: 'Montar uma proposta', papeis: TODOS,
        passos: [
          'Em Propostas, clique em “Nova proposta” e escolha a unidade. Só aparecem unidades Disponíveis ou Reservadas.',
          'Dê um nome à proposta no campo “Nome da proposta” (ex.: “Nome Completo - Empresa”). Ele aparece na lista e entra na busca, para achar rascunhos e saber de qual tratativa é.',
          'O fluxo da tabela já vem montado. Use “Modelo da tabela”, “Mensais até a entrega”, “Semestrais”, “Anuais” ou “Até as chaves” para trocar o modelo (Mensais, Semestrais e Anuais seguem o “Ajustar para” marcado: com “Zerar nominal”, o total fecha o preço de tabela e o PV fica positivo; com “Zerar PV”, a parcela usa a “Margem de desconto” escolhida na barra logo abaixo — 100% zera o PV (desconto máximo), 70% dá 70% desse desconto e o PV fica positivo com o resto; começa em 50%, e o limite é 85% para imobiliárias e corretores e 100% para o administrador), ou edite as séries (quantidade, periodicidade, 1º vencimento e valor). A grade se reorganiza sozinha em ordem de data (ao sair do campo de data, ao trocar a periodicidade e ao incluir série), com o financiamento sempre por último.',
          'Nos campos de número da grade, dá para digitar uma conta, como no Excel: 8537,44*4, 1.000,00 x 3 ou (17937,19+5979,07)/2 (aceita + - * / e parênteses; x e ÷ também valem). Enquanto você digita, o resultado aparece logo abaixo do campo (“= 34.149,76”); ao sair do campo (Tab ou Enter), o valor vira o resultado. Esc desfaz.',
          'Toda parcela antes das chaves precisa vencer até o mês da entrega. Se a série tiver parcelas demais, a linha fica vermelha e o sistema diz quantas cabem (ex.: “Cabem 7 parcelas semestrais até a entrega (out/2030); a série tem 8”). Com erro, a proposta não pode ser enviada.',
          'Em “Ajustar para”, escolha “Zerar nominal” (já vem marcado: o valor total fica igual ao da tabela; o PV pode ficar abaixo) ou “Zerar PV” (o valor presente fica igual ao da tabela). Depois clique em “⟲ ajustar” na série que vai absorver a diferença. O preço nunca passa do preço de tabela: se zerar o PV exigir isso, a série para no preço de tabela e o sistema avisa que, com essa condição, não dá para chegar ao PV 0 (antecipe parcelas para melhorar). Se por qualquer motivo o preço passar da tabela (por exemplo, depois de “Aumentar o ato”), a proposta mostra um erro e não pode ser enviada até voltar ao preço de tabela.',
          'Acompanhe o comparativo tabela × proposta: valor total, PV (valor presente), preço do m² e captação até as chaves, cada um com a variação em % e a diferença em R$. Logo abaixo aparecem o desconto nominal e o desconto em valor presente, em R$.',
          'A tabela “Captação acumulada” mostra o % recebido em cada marco (3, 6, 12... meses e até a entrega).',
          'Confira a comissão. Ela sai das parcelas do sinal: de cada parcela, 70% vai para a comissão e 30% para o incorporador. Dentro da comissão, a coordenação de vendas (0,5%) recebe primeiro, dividida em 2 parcelas (0,25% + 0,25%), e o restante vai para a imobiliária (5%), até completar 5,5%. A tabela mostra quanto vai para cada um em cada parcela.',
          'Se o sinal cobre a comissão inteira numa parcela só, a coordenação recebe os 0,5% nela. A equipe pode mudar, numa proposta, em quantas parcelas a coordenação recebe (1, 2 ou 3).',
          'O sinal precisa ser de pelo menos 7,86% do valor (5,5% ÷ 70%). Se não cobrir, use “Aumentar o ato para cobrir a comissão”.',
          'Vincule a pasta do comprador (só pastas da sua imobiliária; no modo simulador, quem vincula é a equipe) e escreva as observações (saem na carta).',
          'Clique em “Salvar rascunho” ou “Enviar para análise”.',
        ],
        atencao: 'Permuta exige descrição nas observações (bem, valor de avaliação). A grade precisa estar sem erros (vencimentos e parcelas) para enviar.',
      },
      {
        titulo: 'Simulação de INCC', papeis: ['admin'],
        texto: 'Antes da Comissão, a seção “Simulação de INCC” (recolhida) corrige só o fluxo da proposta pelo INCC até a entrega e mostra quanto o cliente pagaria de correção — para comparar com o desconto que você não aplicou.',
        passos: [
          'Clique em “Simulação de INCC” para abrir e informe o INCC estimado em % ao ano (ex.: 6 ou 5,5).',
          'O quadro mostra a proposta sem correção, a proposta corrigida, a correção que o cliente pagaria (em reais e em valor presente) e o desconto não aplicado (o PV da proposta acima da tabela).',
          'A faixa colorida diz se o desconto não aplicado cobre a correção, comparando os dois em valor presente.',
          '“Fluxo mês a mês” mostra cada mês: parcela, valor corrigido, correção do mês e correção acumulada. “Baixar planilha (Excel)” leva esse fluxo para o Excel.',
        ],
      },
      {
        titulo: 'Simulação (corretores e imobiliárias)', papeis: ['imobiliaria', 'corretor'],
        texto: 'Quando o administrador deixa a proposta como simulador, corretores e imobiliárias simulam o fluxo nas unidades disponíveis e nas unidades reservadas para uma pasta deles, e salvam o rascunho. Não aparecem o botão “Enviar para análise” nem a escolha da pasta.',
        passos: [
          'Monte a simulação como em “Montar uma proposta” e clique em “Salvar rascunho”.',
          'A equipe de vendas abre o rascunho, ajusta o fluxo se for preciso, vincula a pasta do comprador e envia para aprovação.',
        ],
      },
      {
        titulo: 'Dar sequência aos rascunhos dos corretores', papeis: EQUIPE,
        passos: [
          'Em Propostas, filtre por “Rascunho” (ou busque pelo nome da proposta, cliente ou corretor) e abra a simulação.',
          'Ajuste o fluxo, escolha a pasta em “Pasta do comprador” e clique em “Enviar para análise”.',
          'O administrador liga e desliga o modo simulador em Parâmetros da proposta › “Corretores e imobiliárias enviam propostas e vinculam pastas”.',
        ],
      },
      {
        titulo: 'Resumo para o cliente (WhatsApp)',
        passos: [
          'Com a simulação montada, clique em “Resumo para o cliente”, no canto inferior direito da tela da proposta.',
          'O resumo sai sem o destacamento da intermediação: o sinal aparece cheio, sem o quadro da comissão e sem a condição sobre os honorários. O total é o total da proposta.',
          'No celular, abre o “compartilhar”: escolha o WhatsApp e a conversa do cliente. No computador, o PDF é baixado para você anexar na conversa.',
          'O “Resumo da proposta” (no topo) continua com a intermediação destacada, para uso interno.',
        ],
      },
      {
        titulo: 'Resumo por status e ordenação da lista',
        passos: [
          'No topo de Propostas, cada quadro mostra quantas unidades há em cada status: Todas, Rascunho, Em análise, Devolvida para ajuste, Aprovada, Recusada e Cancelada. A proposta conjunta conta uma vez por unidade (3 unidades = 3), igual à lista de Contratos.',
          'Cada quadro mostra também o VGV do status: a soma do valor das propostas (o mesmo da coluna Valor), uma por unidade. Passe o mouse para ver o valor exato.',
          'Clique num quadro para ver só as propostas daquele status. Clique de novo (ou em “Todas”) para tirar o filtro. “Todas” deixa de fora as canceladas.',
          'Para ordenar a lista, clique no título da coluna: Código, Unidade, Comprador, Imobiliária, Corretor e Status em ordem alfabética; Valor e PV do maior para o menor; Atualizada da mais recente. Clique de novo para inverter.',
        ],
      },
      {
        titulo: 'Simulação em moeda estrangeira',
        passos: [
          'Na proposta, abaixo do gráfico do fluxo, abra “Simulação em moeda estrangeira”. Escolha “US$ dólar americano”, “€ euro” ou outra moeda em “Outra moeda” (libra, iene, franco suíço, dólar canadense, yuan e as demais com cotação do Banco Central Europeu).',
          'O sistema busca a cotação do dia e mostra a data e a fonte. Para simular com outra cotação, digite-a no campo “Cotação”; “Usar a do dia” volta para a automática. Moeda sem cotação automática: digite a cotação.',
          'A tabela mostra cada série, o total, o valor presente (PV) e o preço de tabela na moeda escolhida, com o valor em reais ao lado.',
          'A tabela sai no idioma da moeda (dólar americano em inglês, iene em japonês, yuan em chinês…), com datas e números no formato do país. Para mostrar a um cliente de outro país, troque em “Idioma da tabela” (português, inglês, espanhol, francês, alemão, italiano, português de Portugal, japonês ou chinês).',
          'É só simulação: a proposta, o contrato e os boletos continuam em reais.',
        ],
      },
      {
        titulo: 'Financiamento direto', papeis: ['admin'],
        passos: [
          'Na grade da proposta, no financiamento, mude o “Nº parc.” para o número de parcelas mensais (ex.: 60) e ajuste o 1º vencimento e o valor. A série passa a se chamar “Financiamento direto”.',
          'No PV, o saldo inteiro conta no mês do financiamento da tabela (no Duo Haus, novembro de 2030), qualquer que seja o prazo. Por isso, parcelar mais longo não piora o PV.',
          'O “ajustar” da linha também funciona no financiamento direto.',
          'Na carta, a forma de pagamento sai como “Financiamento direto com a incorporadora”; no Quadro Resumo, como “Financiamento direto – saldo do preço”, pago à vendedora em parcelas mensais.',
          'Só o administrador monta financiamento direto. Corretores e imobiliárias usam o financiamento em parcela única.',
        ],
      },
      {
        titulo: 'Atribuir a proposta a uma imobiliária ou corretor', papeis: EQUIPE,
        passos: [
          'Abra a proposta (ou comece uma nova). Abaixo da unidade e da pasta aparece “Imobiliária e corretor”, com quem está hoje.',
          'Clique em “Atribuir”, escolha a imobiliária e, se quiser, o corretor dela (ou deixe “Sem corretor (só a imobiliária)”), e clique em “Atribuir”.',
          'Na proposta nova, a escolha é aplicada quando você clicar em “Salvar rascunho” ou “Enviar para análise”.',
          'A imobiliária e o corretor escolhidos passam a ver a proposta na lista deles. Com pasta vinculada, a imobiliária é sempre a da pasta.',
          'A troca fica no Histórico da proposta. Não é possível com contrato em assinatura.',
        ],
      },
      {
        titulo: 'Alterar uma proposta já aprovada', papeis: ['admin'],
        passos: [
          'Abra a proposta aprovada e clique em “Alterar proposta aprovada”.',
          'Escreva o motivo e clique em “Desfazer aprovação e alterar”. A proposta volta para “Devolvida” e a unidade volta para “Proposta enviada” no espelho.',
          'Minutas de contrato já emitidas são canceladas e a conferência do pagamento precisa ser feita de novo em Contratos.',
          'Altere o fluxo e clique em “Enviar para análise”. A aprovação segue a alçada: aprova sozinha se couber; senão, aprove em “Análise da equipe”.',
          'Na proposta conjunta, use o botão na aba “Conjunta”: todas as unidades do grupo voltam juntas e, depois de alterar, “Enviar para análise” envia o grupo de novo.',
          'Não é possível depois que o contrato foi enviado para assinatura (em qualquer unidade do grupo). Com envelope montado, cancele o envelope em Contratos antes.',
        ],
      },
      {
        titulo: 'Reabrir uma proposta cancelada', papeis: EQUIPE,
        passos: [
          'Em Propostas, filtre por “Cancelada”, abra a proposta e clique em “Reabrir proposta”.',
          'Escreva o motivo e clique em “Reabrir”. A proposta volta com o mesmo código, cliente e fluxo.',
          'Se a unidade ainda está com este cliente no espelho, a proposta volta como “Devolvida” e a unidade vai para “Proposta enviada”.',
          'Se a unidade já foi liberada, está com outro cliente ou em outra etapa, a proposta volta como “Rascunho” e o espelho não muda: ela não segura a unidade até ser enviada. Se for preciso, troque a unidade.',
          'Confira os vencimentos (os que já passaram precisam de nova data) e clique em “Enviar para análise”. A aprovação segue a alçada de novo.',
          'Proposta conjunta cancelada inteira volta com todas as unidades. Uma unidade cancelada sozinha volta como proposta separada.',
          'Os contratos cancelados não voltam: emita de novo depois da aprovação e refaça a conferência do pagamento. Se o contrato já tinha sido assinado por todos, faça uma proposta nova.',
          'Se a pasta do cliente foi para “Devolução de Pix” ou “Cliente cancelado”, ela não volta: vincule uma pasta ativa antes de enviar.',
        ],
      },
      {
        titulo: 'Não destacar a comissão de uma parcela do sinal', papeis: EQUIPE,
        passos: [
          'Na proposta em rascunho ou devolvida, vá até “Comissão”. A tabela mostra uma linha por parcela do sinal.',
          'Desmarque “Destacar comissão” na parcela que não deve pagar comissão. Ela fica inteira para o incorporador.',
          'O total da comissão não muda: ele sai das parcelas que continuam marcadas, em ordem de vencimento e na proporção de “Do sinal para a comissão” (normalmente 70%), até completar.',
          'Se as parcelas marcadas não bastarem, aparece “Sinal insuficiente”. Aumente o sinal, marque outra parcela ou aumente a proporção. Enviada assim, a proposta não é aprovada automaticamente.',
          'Trocar o modelo do fluxo (“Modelo da tabela”, “Mensais até a entrega” e outros) monta o fluxo de novo, com todas as parcelas marcadas.',
          'Proposta já aprovada: use “Alterar proposta aprovada” (administrador) antes de mudar.',
        ],
      },
      {
        titulo: 'Quem aprova (alçada)', papeis: TODOS,
        itens: [
          'Aprovação automática: PV dentro da tabela e sinal cobrindo a comissão. A proposta é aprovada na hora e a unidade vai para “Proposta aprovada”.',
          'Sec. Vendas: PV um pouco abaixo da tabela (dentro do limite definido pela incorporadora).',
          'Administrador: descontos maiores.',
          'A tela mostra antes do envio quem vai aprovar a proposta.',
          'A proposta pode ser enviada mesmo com PV abaixo da tabela: ela não é aprovada sozinha e fica “Enviada, aguardando” a Sec. Vendas ou o Administrador, conforme o desconto. Vale para propostas feitas por corretor, imobiliária ou gerente.',
          'O que bloqueia o envio são só os erros da grade (vencimento, parcelas, valor) e a permuta sem descrição.',
        ],
      },
      {
        titulo: 'Proposta conjunta (várias unidades para o mesmo cliente)', papeis: TODOS,
        passos: [
          'Na proposta, depois de escolher a primeira unidade, clique em “Adicionar unidade” para cada unidade a mais. Para tirar uma, clique no “×” ao lado dela.',
          'Ao trocar, adicionar ou tirar uma unidade com o fluxo já preenchido, o sistema pergunta: “Manter o fluxo” deixa as parcelas com os mesmos valores e datas e recalcula o PV sobre o novo preço (ex.: testar a mesma condição na 704 em vez da 904); “Recomeçar pela tabela” volta ao fluxo da tabela da nova seleção.',
          'A simulação passa a ser do conjunto: área, preço de tabela e fluxo da tabela somados. Monte o fluxo sobre 100% do total, como numa proposta comum (modelos, “⟲ ajustar”, comissão).',
          'Abaixo das unidades aparece a divisão: o peso de cada uma é o preço de tabela dela dividido pela soma. Ex.: unidades de R$ 400 mil, R$ 400 mil e R$ 200 mil ficam com 40%, 40% e 20%.',
          'Ao clicar em “Salvar rascunho” ou “Enviar para análise”, cada unidade vira uma proposta própria, com as mesmas datas e quantidades e cada parcela dividida pelo peso. Os centavos do arredondamento ficam na última unidade, para a soma bater com a simulação.',
          'Na proposta salva, use as abas no topo: “Conjunta” mostra tudo junto (e é onde se edita); cada aba com código e unidade mostra a proposta daquela unidade sozinha.',
          'O “Resumo da proposta” sai do que está na tela: na aba “Conjunta”, com todas as unidades e o fluxo total; na aba de uma unidade, só com ela.',
          'Na lista de Propostas, o conjunto aparece numa linha só, marcada “conjunta”, com as unidades, o valor somado e o PV do conjunto.',
          'Com mais de 3 unidades, os códigos e as unidades aparecem resumidos (“PR-0080 a PR-0109” quando são seguidos, ou “PR-0074, PR-0075 e mais 4”), com “conjunta · N unidades” embaixo. Passe o mouse sobre a linha para ver a lista completa.',
        ],
        atencao: 'As propostas de um conjunto são enviadas e analisadas juntas: a alçada é calculada pelo PV do conjunto, e aprovar, devolver ou recusar vale para todas as unidades. Depois de aprovadas, cada unidade segue sozinha para contrato e assinatura.',
      },
      {
        titulo: '2º proponente (dois compradores no mesmo contrato)', papeis: TODOS,
        passos: [
          'Crie uma pasta para cada comprador, cada uma com os seus documentos, estado civil e cônjuge (ex.: dois solteiros, ou um casado e um solteiro). As duas precisam ser de pessoa física e da mesma imobiliária.',
          'Na proposta, escolha a pasta do 1º comprador em “Pasta do comprador”. Logo abaixo aparece “2º proponente (opcional)”: escolha a pasta do segundo comprador.',
          'O resto segue igual: uma proposta, um fluxo, um sinal (um pagamento só) e uma comissão. No espelho e nas listas, o cliente aparece como “Fulano e Beltrano”.',
          'A Carta Proposta, o Quadro Resumo e a Intermediação qualificam os dois compradores (e os cônjuges, quando houver), com 50% da unidade para cada. No restante do contrato vale o termo “COMPRADOR”, que serve para um ou mais compradores.',
          'Para tirar o 2º proponente, escolha “— sem 2º proponente —” e salve.',
        ],
        atencao: 'A proposta só é aprovada com a documentação das duas pastas aprovada em Pastas.',
      },
      {
        titulo: 'Analisar uma proposta conjunta', papeis: ['vendas', 'admin'],
        passos: [
          'Abra a proposta e fique na aba “Conjunta”. O quadro “Análise da proposta conjunta” vale para todas as unidades.',
          'Clique em “Aprovar”, “Devolver com contraproposta” ou “Recusar” (com o motivo). A contraproposta é feita sobre o total, na aba “Conjunta”, e dividida entre as unidades pelo preço de tabela. Se uma unidade não puder ser aprovada (por exemplo, já negociada no espelho), nenhuma é aprovada e o sistema avisa o motivo.',
          'Para cancelar uma unidade só depois da aprovação (desistência de uma delas), abra a aba da unidade e clique em “Cancelar só esta unidade”. “Cancelar a proposta conjunta”, na aba “Conjunta”, cancela todas.',
        ],
      },
      {
        titulo: 'Proposta de lote (loteamento)', papeis: TODOS,
        passos: [
          'Em “Nova proposta”, escolha o lote (só aparecem Disponíveis ou Reservados) e a pasta do comprador.',
          'Em “Plano de pagamento”, clique no plano: o cartão mostra o sinal, as parcelas e os juros de cada um.',
          'Ajuste o sinal (%), as vezes do sinal, o número de parcelas de cada série e o dia de vencimento. A tabela abaixo mostra as parcelas; não há valor presente.',
          'O quadro “Aprovação” diz quem aprova: dentro do plano, aprova sozinha; sinal menor, mais vezes, prazo maior ou sinal sem cobrir a comissão vão para a Sec. Vendas; desconto maior ou juros menores, para o administrador.',
          'Salve e envie como qualquer proposta. A equipe vê os motivos “Fora do plano” e aprova, recusa ou usa “Devolver para ajuste”.',
        ],
        dica: 'A comissão do lote é calculada sobre o valor do lote (com desconto), sem os juros das parcelas. Proposta conjunta de lotes ainda não existe: faça uma por lote.',
      },
      {
        titulo: 'Buscar propostas', papeis: TODOS,
        texto: 'Na lista de Propostas, use o campo de busca para encontrar pelo nome da proposta, unidade, nome do cliente, imobiliária, corretor ou código. A busca não diferencia acentos nem maiúsculas e funciona junto com o filtro de status.',
      },
      {
        titulo: 'Parâmetros da proposta', papeis: ['admin'],
        passos: [
          'Em Propostas, clique em “Parâmetros da proposta”.',
          'Dias de vencimento: marque os dias do mês permitidos nas parcelas (o ato, na data da proposta, fica de fora). Esses dias aparecem como opção em “Vencimento” no editor.',
          'Alçadas: ligue ou desligue a aprovação automática e defina o PV mínimo (em % do VPL da tabela) para aprovação automática e para a Sec. Vendas. Abaixo do percentual da Sec. Vendas, só o administrador aprova.',
          'Comissão: informe a da imobiliária, a parte de cada parcela do sinal que vai para a comissão e, se quiser, o “Prazo máximo para destacar a comissão (meses)”. Com prazo, só as parcelas de sinal que vencem até esse número de meses depois da data da proposta pagam comissão; vazio = sem limite.',
          'Coordenação de vendas: escolha “Não há coordenação”, “Sai do sinal (destacada na proposta)” ou “Paga à parte pelo incorporador (fora do sinal)”. Nos dois últimos, informe quem coordena e o %; quando sai do sinal, também em quantas parcelas.',
          'Clique em “Salvar parâmetros”. Vale para as próximas propostas abertas.',
          'Preços, captações (séries e percentuais), vigência e o PDF da tabela ficam no menu Tabela de vendas; o mês da entrega, em Empreendimento.',
        ],
      },
      {
        titulo: 'Proposta devolvida ou recusada', papeis: PARCEIROS,
        texto: 'A proposta devolvida volta a ser editável e mostra o motivo no topo: ajuste e envie de novo. Proposta recusada ou cancelada fica só para consulta; se o cliente voltar atrás no cancelamento, peça à equipe de vendas para reabrir.',
      },
      {
        titulo: 'Contraproposta recebida', papeis: PARCEIROS,
        passos: [
          'Quando a equipe devolve com contraproposta, a proposta aparece como “Devolvida para ajuste” com a marca “com contraproposta” na lista.',
          'No quadro “Contraproposta”, veja quem fez, quando e o motivo. A tabela “O que mudou” compara a proposta original com a contraproposta: valor total, PV sobre a tabela, sinal e comissão. Abaixo, as séries que saíram aparecem riscadas e as que entraram, em negrito.',
          'Use as abas “Contraproposta” e “Proposta original” para ver cada versão completa na grade, com o comparativo e a captação.',
          'Se o cliente aceitar, clique em “Aceitar contraproposta”: a proposta é aprovada na hora e a unidade vai para “Proposta aprovada”. Vincule a pasta antes.',
          'Se o cliente pedir outra condição, altere a grade e clique em “Enviar para análise”: ela volta para a equipe, com a alçada calculada de novo.',
        ],
        atencao: 'Depois de alterar a grade, o botão “Aceitar contraproposta” fica desligado: o que foi alterado precisa passar pela análise.',
      },
      {
        titulo: 'Resumo da proposta', papeis: TODOS,
        texto: 'O botão “Resumo da proposta” gera um PDF (e o botão “Word”, o mesmo em .docx) com o imóvel, os proponentes, o fluxo de pagamento, a intermediação e as condições gerais. É um resumo para o cliente conferir: sai só com os campos preenchidos e sem assinaturas. A carta para assinatura, com os dados conferidos pela IA, é emitida em Contratos.',
      },
      {
        titulo: 'Analisar propostas', papeis: EQUIPE,
        passos: [
          'Abra a proposta enviada. Confira o PV, o fluxo e a comissão (a equipe pode ajustar a comissão).',
          'Aprovar: a unidade vai para “Proposta aprovada” no espelho, com valor e PV. A documentação da pasta precisa estar aprovada.',
          'Devolver com contraproposta: a grade fica liberada para você. Altere séries, valores, vencimentos e, se precisar, a comissão; escreva o motivo e clique em “Devolver com contraproposta”. O corretor verá a original e a sua versão lado a lado, e pode aceitar com um clique (aprovação na hora).',
          'Se você não alterar a grade, o botão só devolve a proposta para ajuste, com o motivo. “Desistir” descarta as alterações.',
          'A Sec. Vendas só faz contraproposta dentro da sua alçada (PV a partir do limite dela); abaixo disso, só o administrador.',
          'Recusar ou cancelar: o motivo é obrigatório.',
        ],
        dica: 'Com o módulo desligado, só o administrador vê Propostas (para testar). Tabela e taxa são configuradas pela Launch; dias de vencimento, alçadas, comissão da imobiliária, coordenação de vendas (percentual e em quantas parcelas) e a parte do sinal para a comissão, pelo administrador em “Parâmetros da proposta”.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'fluxo', modulo: 'fluxo', titulo: 'Fluxo consolidado', papeis: ['admin'],
    resumo: 'O fluxo de recebimento do incorporador com todas as propostas aprovadas, mês a mês, já sem a comissão.',
    responsabilidades: { admin: ['Acompanhar a curva de recebimento e exportar o fluxo para as análises de caixa.'] },
    blocos: [
      {
        titulo: 'O que entra no fluxo',
        texto: 'Entram as propostas aprovadas (a mais recente de cada unidade). Ficam de fora as pastas de clientes que desistiram. Os valores são nominais, sem correção pelo INCC. A comissão sai do sinal; o que o sinal não cobre sai das parcelas seguintes. Nos contratos sem intermediação, nada é abatido. Permutas não entram no caixa.',
      },
      {
        titulo: 'Usar a tela',
        passos: [
          'No menu, abra “Fluxo consolidado”.',
          'Filtre por Unidade, Imobiliária, Cliente, Tipologia ou Final. O botão “Consolidado” limpa os filtros.',
          'Os quadros mostram unidades, VGV aprovado, comissão, líquido do incorporador, quanto entra até as chaves e quanto vem do financiamento.',
          'Na “Curva de recebimento”, escolha “Mensal” ou “Anual”. As barras são o líquido do período; a linha é o % acumulado.',
          'Em “Tabela × aprovado”, compare o que a tabela previa para as unidades aprovadas (linha tracejada) com o fluxo aprovado (linha cheia): em cima, o recebimento por período até as chaves (o financiamento aparece à parte, abaixo do gráfico); embaixo, o valor presente acumulado, já com o financiamento. Passe o mouse para ver os valores de cada período; no fim, a diferença de valor presente entre o aprovado e a tabela.',
          'A tabela mostra bruto, comissão, líquido, acumulado e % acumulado de cada período. “Exportar CSV” baixa essa tabela para o Excel.',
          'Em “Estatísticas”, agrupe por imobiliária, tipologia ou final para ver unidades, VGV, ticket médio, R$/m², comissão e líquido.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'assinaturas-imobiliaria', modulo: 'contratos', titulo: 'Assinaturas dos contratos', papeis: ['imobiliaria'],
    resumo: 'Acompanhe os contratos das suas pastas em assinatura na D4Sign: quem já assinou e quem falta.',
    responsabilidades: { imobiliaria: ['Acompanhar as assinaturas pendentes e lembrar o cliente de assinar pelo link da D4Sign.'] },
    blocos: [
      {
        titulo: 'Acompanhar as assinaturas',
        passos: [
          'No menu, clique em “Assinaturas”. Aparecem só os contratos das pastas da sua imobiliária.',
          'Na visão “Quadro por etapa”, cada cartão mostra a unidade, o cliente, quantos já assinaram e há quantos dias está parado. As colunas dizem com quem está: Comprador, Imobiliária, Incorporadora, Testemunhas ou Assinado.',
          'Em “Relatório de assinaturas”, veja assinante por assinante (quem assinou e quando) e exporte em Excel.',
          'A assinatura é feita pelo link que a D4Sign envia por e-mail (ou WhatsApp) a cada assinante. Se alguém não recebeu, fale com a Secretaria de Vendas para reenviar.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'gestao', modulo: 'gestao', titulo: 'Gestão do empreendimento', papeis: ['admin'],
    resumo: 'Fotografias do resultado do empreendimento: a viabilidade como Base 0 e os acompanhamentos, com o realizado e o a realizar mês a mês, comparados entre si.',
    responsabilidades: {
      admin: [
        'Lançar a viabilidade como Base 0 e fechar a fotografia.',
        'A cada acompanhamento (mensal, trimestral ou quando precisar), criar uma fotografia, trocar os meses até o corte pelo realizado, revisar os parâmetros e a curva de obra, e fechar.',
        'Conferir os avisos da fotografia antes de fechar.',
      ],
    },
    blocos: [
      {
        titulo: 'Criar o projeto',
        passos: [
          'No menu, abra Incorporação › “Gestão do empreendimento” e clique em “Novo projeto”.',
          'Informe nome, cidade, tipo, “Início (mês)”, “Entrega (mês)” e “Término do fluxo (mês)”. O término é o último mês do fluxo: inclua os recebimentos e a quitação do financiamento depois da entrega.',
          'Em “Empreendimento ligado”, escolha o empreendimento do sistema para buscar o estoque e a tabela de vendas. Sem empreendimento ligado, o estoque é informado à mão.',
        ],
      },
      {
        titulo: 'Base 0 (viabilidade)',
        passos: [
          'No projeto, clique em “Criar Base 0 (viabilidade)”.',
          'Na aba “Mês a mês”, clique numa célula e digite o valor (sempre positivo; custos aparecem em vermelho). Dá para colar um bloco copiado do Excel.',
          'Para lançar só o total de uma classe, use o ícone de varinha ao lado do nome: “Distribuir um total igual por mês” ou “pela curva de obra”, entre os meses escolhidos.',
          'Em “Parâmetros” e “Curva de obra”, informe o que a ferramenta deve calcular (veja abaixo). O que for lançado à mão sempre vale mais que o cálculo.',
          'Confira a aba “Resumo” e clique em “Fechar fotografia”.',
        ],
      },
      {
        titulo: 'Nova fotografia (acompanhamento)',
        passos: [
          'No projeto, clique em “Nova fotografia”, dê um nome, informe a “Data de corte” (último mês realizado) e de qual fotografia ela parte (padrão: a última).',
          'A nova fotografia copia parâmetros, curva e valores da origem. Troque os meses até o corte pelo realizado: digitando, colando do Excel ou pela aba “Importar relatório”.',
          'Revise os parâmetros (estoque, velocidade, percentuais, custo total da obra, financiamento) e a curva de obra.',
          'Confira os avisos no “Resumo” e clique em “Fechar fotografia”. Fechada, ela não muda mais; para corrigir, crie outra a partir dela.',
        ],
        dica: 'Cores da grade: fundo amarelado = realizado; marca azul à esquerda = lançado à mão; itálico cinza = calculado. Apagar o valor de um mês futuro volta ao cálculo.',
      },
      {
        titulo: 'Classes',
        itens: [
          'Receita: Realizada (recebido), Garantida (carteira a receber das vendidas), A realizar (estoque), Outras receitas e Inadimplência (previsão).',
          'Custo: Terreno, Construção, Publicidade, Stand, Comissões, Premiações, Impostos, Gestão da incorporação, Incorporação (cartório, projetos, legal) e Juros e despesas bancárias.',
          'Financiamento bancário: Liberações, Amortização e Juros.',
          'Resultado = receitas − custos − juros do financiamento. Margem = resultado ÷ receita.',
        ],
      },
      {
        titulo: 'O que a ferramenta calcula no a realizar',
        itens: [
          'Receita do estoque: em “Parâmetros”, “Buscar estoque agora” traz as unidades Disponíveis, em Reserva Técnica e Bloqueadas, com o preço da tabela vigente corrigido até a data de corte pelo índice escolhido. Também dá para informar unidades e VGV à mão. As vendas seguem a velocidade (unidades ou % do estoque por mês) e cada venda recebe pelo fluxo de pagamento (“Usar o fluxo da tabela” copia as séries da tabela de vendas).',
          'Comissões e premiações: % sobre cada venda futura (comissão padrão 5%). Como boa parte da comissão é paga destacada, o realizado fica baixo; a comparação vale no a realizar.',
          'Impostos: % sobre a receita recebida em cada mês futuro (padrão 4%; ajuste no horizontal ou com a reforma tributária).',
          'Inadimplência: % sobre o que falta receber. O valor em atraso hoje é só informativo.',
          'Construção: o custo total da obra menos o já gasto vira o novo 100% e segue a curva de obra prevista (ou % informado mês a mês).',
          'Financiamento: o saldo a liberar acompanha a curva de obra (ou % informado); até a entrega os juros somam ao saldo; depois, o saldo é pago no prazo informado (padrão 6 parcelas), com juros sobre o que resta.',
          'Para lançar alguma dessas classes só à mão, marque-a em “Classes lançadas à mão”.',
        ],
      },
      {
        titulo: 'Curva de obra',
        passos: [
          'Na aba “Curva de obra”, informe o % realizado de cada mês até o corte e o % previsto de cada mês depois dele.',
          '“Ajustar o previsto ao saldo” mantém o formato da curva que faltava e faz o saldo da obra virar o novo 100%.',
          '“Distribuir igual até a entrega” divide o que falta igualmente até o mês da entrega.',
          'O gráfico compara a curva da fotografia com a da Base 0.',
        ],
      },
      {
        titulo: 'Importar relatório do ERP',
        passos: [
          'Na fotografia aberta, abra “Importar relatório” e escolha o tipo: contas pagas, recebidas (entram até o corte, como realizado), a pagar ou a receber (entram depois do corte).',
          'Envie o arquivo exportado do UAU, Sienge, Mega ou outro (.xlsx ou .csv) e confira as colunas de data, valor e conta.',
          'No de-para, escolha a classe gerencial de cada conta (ou “Ignorar”). “Sugerir pelas palavras” preenche o que reconhecer. O de-para fica guardado no projeto.',
          'Confira o quadro de conferência (total do arquivo, importado, sem classe, fora do período) e clique em “Importar para a fotografia”. Cada classe e mês importados substituem o que estava lançado neles.',
        ],
      },
      {
        titulo: 'Comparativo e evolução',
        itens: [
          '“Comparativo”: as fotografias lado a lado, como a planilha de acompanhamento, com a variação contra a Base 0 ou contra a anterior. Clique numa classe para ver o acumulado mês a mês de cada fotografia. “Excel” exporta o quadro.',
          '“Evolução”: resultado e margem por fotografia, a ponte que mostra o que mudou o resultado desde a Base 0 e as curvas de obra.',
          'Indicadores de cada fotografia: exposição máxima de caixa, TIR, VPL (taxa em Parâmetros) e payback.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'cronograma', modulo: 'cronograma', titulo: 'Cronograma de incorporação', papeis: ['admin'],
    resumo: 'O passo a passo do desenvolvimento do empreendimento, da análise do terreno ao lançamento, com predecessoras, responsáveis, caminho crítico e o que está pendente.',
    responsabilidades: {
      admin: [
        'Criar o cronograma do projeto, marcar o que não se aplica, definir responsáveis e e-mails e gravar a linha de base.',
        'Atualizar a situação das ações (não iniciada, em andamento com %, concluída) e registrar impedimentos.',
        'Acompanhar o caminho crítico e as ações atrasadas no Resumo.',
      ],
    },
    blocos: [
      {
        titulo: 'Criar o cronograma',
        passos: [
          'No menu, abra Incorporação › “Cronograma” e clique em “Novo cronograma”.',
          'Informe o nome, a cidade (para os feriados locais), o modelo (o padrão é o “revisado”, com 143 linhas; o original da planilha, com 137, continua disponível) e a data de início, e clique em “Criar cronograma”. O vínculo com um empreendimento do sistema ou com um projeto da Gestão é opcional.',
          'Na aba “Lista”, desmarque “Aplica” nas ações que não valem para este projeto (elas passam a ter duração zero e não travam as outras).',
          'Clique em cada ação para informar o responsável e os e-mails para avisar.',
          'Quando o plano estiver certo, clique em “Gravar linha de base”: as datas de agora viram a referência para medir atrasos.',
        ],
        dica: 'As datas são calculadas em dias úteis, sem fins de semana e feriados. Feriados locais: botão “Feriados”, com a cidade igual à do cadastro do projeto.',
      },
      {
        titulo: 'Atualizar o andamento',
        passos: [
          'Para concluir, clique no quadradinho ao lado do nome da ação (em qualquer visão). Ela fica verde e riscada; clique de novo para desfazer.',
          'Para os outros casos, clique na ação e escolha “Não iniciada”, “Em andamento” (com o % de andamento) ou “Concluída”. As datas reais são preenchidas sozinhas e podem ser corrigidas.',
          'Se algo trava a ação, marque “Há um impedimento” e descreva. Ela aparece em vermelho no Resumo com os dias parada.',
          'Ao concluir, as ações que dependiam dela passam para “Liberadas para começar” e os e-mails informados recebem o aviso.',
        ],
      },
      {
        titulo: 'Visões',
        itens: [
          'Resumo: andamento geral, lançamento previsto × linha de base, fases (visão macro) com cor da situação, impedimentos, atrasadas, próximos 15 dias e o que foi feito recentemente.',
          'Linha do tempo: as barras de cada ação, com a linha de base embaixo, o dia de hoje em vermelho e a bandeira nas ações do caminho crítico. Clique no nome de uma fase para abrir e fechar.',
          'Quadro: colunas Liberadas, Em andamento, Com impedimento, Aguardando predecessora e Concluídas.',
          'Lista: todas as linhas com predecessoras, datas previstas, folga e linha de base. “Nova ação” inclui uma ação no projeto.',
          'Por responsável: o que cada pessoa tem pendente.',
          'Filtros: busca, responsável, só pendentes, só caminho crítico. “Excel” exporta tudo.',
        ],
      },
      {
        titulo: 'Cores e termos',
        itens: [
          'Verde: concluída. Azul: em andamento. Âmbar: caminho crítico (sem folga: qualquer atraso empurra o lançamento). Laranja: atrasada. Vermelho: com impedimento. Cinza: ainda não começou.',
          'Folga: quantos dias úteis a ação pode atrasar sem mudar a data do lançamento.',
          'Predecessoras: número da ação; “II” = começa junto (início→início); “TT” = termina junto; “+3” = 3 dias úteis depois. Ex.: 14;15II;16+3.',
          'Ação que ainda não começou não é prevista no passado: se está liberada e atrasada, a previsão parte de hoje e empurra as seguintes.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'indices', modulo: 'indices', titulo: 'Índices de mercado', papeis: ['admin', 'vendas'],
    resumo: 'Histórico dos índices usados na incorporação e na construção, atualizados automaticamente.',
    responsabilidades: { admin: ['Conferir o aviso de fonte com falha e, se precisar, lançar o valor do mês à mão.'] },
    blocos: [
      {
        titulo: 'Usar a tela',
        passos: [
          'No menu, abra Relatórios › “Índices”.',
          'Escolha o índice (INCC-DI, INCC-M, CUB-GO, IPCA, IGP-M, IGP-DI, INPC, Selic, CDI, TR). Os quadros mostram o último mês, o acumulado no ano e em 12 meses.',
          'No gráfico, escolha o período. Nos índices em %, o gráfico é o número-índice (início do período = 100); no CUB-GO, o valor em R$/m².',
          'Na “Calculadora de correção”, informe o valor e os meses (de/até, inclusive) para ver o valor corrigido e o fator.',
        ],
      },
      {
        titulo: 'Atualização',
        texto: 'Os índices são buscados sozinhos a cada 6 horas no Ipeadata (governo federal). A TR vem do Banco Central, que só aceita a consulta pelo navegador: ela é atualizada quando o administrador clica em “Atualizar agora”. Se uma fonte falhar ou mudar o acesso, aparece um aviso no topo da tela com o índice e o motivo.',
      },
      {
        titulo: 'Lançar à mão', papeis: ['admin'],
        passos: [
          'Escolha o índice e clique em “Lançar valor manualmente”.',
          'Informe o mês e a variação (%) ou, no CUB-GO, o valor em R$/m², e clique em “Salvar”.',
          '“Atualizar agora” busca de novo nas fontes automáticas.',
        ],
        atencao: 'Nos índices automáticos, a próxima atualização substitui o valor lançado à mão.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'contratos', modulo: 'contratos', titulo: 'Contratos e assinatura', papeis: EQUIPE,
    resumo: 'Da proposta aprovada ao contrato assinado: conferência das partes com IA, emissão dos documentos e envelope único na D4Sign.',
    responsabilidades: {
      vendas: [
        'Conferir as partes (leitura com IA), o fluxo de pagamento e a comissão de cada venda.',
        'Emitir, conferir e validar os documentos, montar o envelope e acompanhar as assinaturas.',
      ],
      admin: [
        'Manter os dados do empreendimento para contrato, o quadro de áreas, os modelos em Word e os documentos fixos.',
        'Acompanhar os contratos em assinatura.',
      ],
    },
    blocos: [
      {
        titulo: 'Quando a venda aparece aqui',
        texto: 'Em Contratos aparecem as propostas aprovadas cuja pasta está com a documentação aprovada. Abra a venda para seguir as etapas.',
      },
      {
        titulo: 'Iniciar a confecção do contrato',
        passos: [
          'Abra a venda. Enquanto a unidade estiver em “Proposta aprovada” no espelho, aparece no topo o quadro “Iniciar a confecção do contrato”.',
          'Clique em “Iniciar confecção”. A unidade passa para “Confecção de contrato” no espelho e no funil.',
        ],
        dica: 'Se você conferir o fluxo de pagamento ou emitir o primeiro documento sem clicar no botão, o sistema inicia a confecção sozinho.',
      },
      {
        titulo: '1. Partes do contrato (leitura com IA)',
        passos: [
          'Clique em ler os documentos com IA. Ela lê RG, CNH, certidões, comprovantes e, para empresas, contrato social e cartão CNPJ. Com 2º representante, os dados dele aparecem em um quadro próprio para conferir.',
          'Confira cada campo sugerido (nome, nacionalidade, profissão, documento, endereço, regime de bens). Corrija o que for preciso.',
          'Marque como conferido. Só dados conferidos vão para os documentos.',
          'Com 2º proponente, a tela mostra os documentos e as partes de cada comprador em quadros separados (“1º proponente” e “2º proponente”). Leia com IA e confira os dois: a emissão só libera com as duas pastas conferidas. No envelope, a lista de assinantes já traz o 2º comprador e o cônjuge dele, quando houver.',
        ],
        atencao: 'A IA sugere; a responsabilidade pela conferência é da equipe. Compare com os documentos originais.',
      },
      {
        titulo: '2. Unidade e 3. Pagamento',
        itens: [
          'A unidade usa o quadro de áreas importado pelo administrador (área privativa, comum, fração ideal, vagas e escaninho).',
          'Confira as séries do fluxo aprovado e os beneficiários da comissão (nome, documento, valor e forma), e marque o fluxo como conferido. A comissão já vem com duas linhas: a imobiliária da proposta (5%) e a coordenação de vendas (0,5%). Elas saem no item 9.3 do Quadro Resumo como pagas diretamente pelo comprador. Por isso o sinal do contrato (item 4.1, alínea a) e o preço já saem sem a comissão: de cada parcela de sinal sai até 70% para a comissão, na ordem, e o restante é o que fica no contrato. A data base da correção (4.3.4) é o dia 01 do mês da data do contrato.',
        ],
      },
      {
        titulo: '4. Emissão',
        passos: [
          'Marque o que emitir. A lista segue a ordem do PDF final: Carta Proposta, Intermediação Imobiliária, Quadro Resumo, Normas e, no fim, os anexos fixos (como o Memorial Descritivo), que entram sempre e sem assinatura. O sistema sugere só o que ainda não foi emitido.',
          'Venda sem coordenação e sem comissão: antes de emitir, marque “Contrato sem intermediação”. A Intermediação Imobiliária sai da lista, a comissão aparece com traço na cláusula 9 do Quadro Resumo (que passa a dizer só que não houve intermediação, sem os itens 9.1 a 9.3 do texto padrão) e na Carta Proposta (sem a condição sobre honorários), o sinal fica inteiro para a vendedora, e a imobiliária e a coordenação não entram como assinantes. A opção vale só para esta unidade. Com documentos já emitidos, cancele-os antes de mudar. Ao desmarcar, confira de novo a comissão e o fluxo de pagamento.',
          'A Intermediação Imobiliária sai pronta: contratante(s) da pasta conferida; imobiliária (nome, CNPJ, CRECI-J) e coordenação de vendas com percentual e valor; valor total da negociação dividido em preço do imóvel + intermediação; e uma linha por parcela do sinal com a parte da imobiliária e da coordenação, tiradas da proposta aprovada. O pagamento é descrito como cobrança mensal única pela Imobitech, que distribui para cada parte.',
          'Pela imobiliária assina sempre o gestor, nunca o corretor. Se a proposta foi feita pelo próprio gestor, é ele; senão, o gestor da imobiliária da proposta. A vendedora não assina a intermediação.',
          'Use “Pré-visualizar” para conferir antes.',
          'Em “Data do contrato”, escolha “Hoje” ou “Outra data” e informe a data. Ela sai no local e data de todos os documentos (Intermediação, Quadro Resumo, Normas e Carta Proposta).',
          'Clique em “Emitir documentos” e confira a data na confirmação. Cada documento ganha um número e fica aguardando validação. Todos saem em PDF e em Word, com os mesmos quadros. Com modelo próprio em Word, o PDF é gerado a partir do Word preenchido.',
          'Sinal na carta e no contrato: no máximo 4 parcelas fixas. Da 5ª parcela do sinal em diante, elas saem como parcelas únicas reajustáveis (INCC até o habite-se); na proposta continuam como sinal. Todas as parcelas da carta saem com pagamento por boleto.',
          'A imobiliária dos documentos é a da pasta do comprador (mesmo quando a proposta foi feita pela equipe). Confira em Imobiliárias e logins › Dados se ela tem CNPJ, CRECI e o responsável: ele assina por ela.',
          'Quem assina: Carta Proposta — cliente(s), imobiliária e vendedora. Intermediação — cliente(s), imobiliária, gerenciadora (coordenação de vendas) e 2 testemunhas. Quadro Resumo — cliente(s) nas páginas de aceite; na última, vendedora, cliente(s) e testemunhas. Normas — cliente(s) no aceite; na última, cliente(s), vendedora e testemunhas. Memorial Descritivo — sem assinaturas.',
          'Precisa ajustar a formatação? Baixe o Word, edite e use “Enviar ajuste”. Pode enviar só o Word: o sistema gera o PDF dele sozinho. A versão sobe e a validação volta para pendente.',
          'Para conferir tudo de uma vez, clique em “Baixar tudo em um PDF”: os documentos ativos e os anexos fixos saem num arquivo só, na mesma ordem do envelope da D4Sign. Documento que só existe em Word fica de fora, e o sistema avisa qual.',
          'Confira e clique em “Validar” em cada documento.',
        ],
      },
      {
        titulo: '5. Envelope de assinatura (D4Sign)',
        passos: [
          'Com todos os documentos validados, clique em “Montar envelope”. Os documentos marcados viram um PDF só, nesta ordem: Carta Proposta, Intermediação Imobiliária, Quadro Resumo, Normas Contratuais e os demais documentos fixos. Na D4Sign o arquivo aparece como “unidade - empreendimento - cliente” (ex.: 206 - Duo Haus - Fulano de Tal).',
          'Clique em “Prévia do envelope (PDF)” e confira. Se algo estiver errado, use “Descartar e ajustar”. Até aqui nada foi para a D4Sign.',
          'Revise os assinantes e a ordem: cliente e cônjuge, imobiliária (o gestor), coordenação de vendas, incorporadora e testemunhas. Cada um pode receber por e-mail ou WhatsApp.',
          'Abaixo da lista, o quadro “Onde cada um assina” mostra as páginas do envelope em que cada assinante vai assinar (as mesmas posições enviadas à D4Sign). Se aparecer “nenhuma linha com este nome” ou “linhas sem assinante”, corrija o nome do assinante para ficar igual ao impresso no documento antes de enviar.',
          'As assinaturas não usam “p.p.”: na pessoa jurídica cada representante assina na sua linha, com a razão social em cima; a imobiliária assina pelo gestor e a vendedora sai com a razão social da SPE.',
          'A assinatura de cada pessoa vai para a linha com o nome dela nos documentos gerados pelo sistema. Por isso, o nome do assinante tem que ser o mesmo que aparece embaixo da linha. Quem não tiver linha com o nome assina na folha de assinaturas da D4Sign.',
          'Clique em “Enviar para assinatura”. Se houver cota na D4Sign, sai na hora. Se a cota da hora já acabou, o envelope entra na fila, a tela mostra a posição e a previsão, e o sistema envia sozinho (pode fechar a página). Para mudar algo antes, clique em “Tirar da fila”.',
          'Quando o envelope sai, a unidade passa sozinha para “Contrato em assinatura” no espelho e a lista de Contratos mostra “Contrato enviado”. Acompanhe quem já assinou e use “Reenviar” para quem está pendente.',
          'Quando todos assinarem, a unidade vira “Vendida” no espelho e o contrato aparece como “Contrato assinado”. Baixe o pacote assinado (ZIP).',
          'Se cancelar o envelope (aqui ou na D4Sign), a unidade volta para “Confecção de contrato”. Uma unidade já vendida não muda sozinha.',
        ],
        dica: 'Para acompanhar todos os envelopes de uma vez, use Vendas › Contratos, aba “Assinaturas”. Todos os documentos do envelope precisam estar em PDF. Documentos emitidos antes de 23/11/2026 não têm a posição das assinaturas: emita de novo para posicionar.',
        atencao: 'Enquanto o envelope estiver montado ou em assinatura, os documentos ficam travados. Para mudar algo, descarte (antes do envio) ou cancele o envelope.',
      },
      {
        titulo: '6. Envio manual pela D4Sign (cota de chamadas)',
        passos: [
          'A API da D4Sign permite 10 chamadas por hora. Enviar pelo sistema gasta 5 por contrato (2 contratos por hora), e a fila de envio cuida da espera. Use o envio manual quando não der para esperar: o sistema só gasta 1 chamada, no vínculo.',
          'Com os documentos validados, clique em “Enviar manualmente pela D4Sign” (ao lado de “Montar envelope”). O sistema junta os documentos num PDF só, sem chamar a D4Sign.',
          'Clique em “Baixar PDF do envelope” e suba o arquivo no cofre da Casa 7, no painel da D4Sign.',
          'Confira a lista de assinantes no sistema e cadastre-os na D4Sign na mesma ordem e com os mesmos e-mails. Use os botões “Copiar” de cada linha ou “Copiar lista de assinantes”. Marque as testemunhas como “Testemunha”.',
          'Posicione as assinaturas nas páginas indicadas em “Onde cada um assina” e envie pela D4Sign.',
          'Copie o link da página do documento na D4Sign, cole em “Link do documento na D4Sign” e clique em “Vincular”. A unidade passa para “Contrato em assinatura” e o sistema acompanha cada assinatura pelos avisos da D4Sign.',
          'Quando todos assinarem, o sistema busca o pacote assinado. Se a cota da hora estiver no limite, ele busca sozinho de madrugada; ou use “Buscar pacote assinado na D4Sign”.',
        ],
        atencao: 'Os e-mails dos assinantes no sistema precisam ser os mesmos usados na D4Sign: é por eles que o sistema sabe quem já assinou.',
      },
      {
        titulo: 'Fila de envio', papeis: EQUIPE,
        passos: [
          'No topo de “Assinaturas”, o quadro “Fila de envio” lista os contratos que esperam a cota da D4Sign, com posição, unidade, cliente e previsão, e mostra quantas chamadas foram usadas na última hora.',
          'O sistema envia o primeiro da fila assim que houver cota para o envio inteiro, das 7h às 22h (horário padrão).',
          '“Passar para a frente” coloca o contrato em primeiro. “Tirar da fila” cancela a espera; o envelope continua montado na tela do contrato.',
          'Se aparecer “Não enviado”, leia o motivo, abra o contrato, corrija e clique em “Enviar para assinatura” de novo. Os outros contratos da fila seguem normalmente.',
          'Administrador: em “Horário de envio”, defina das que horas às que horas o sistema pode enviar sozinho. “Pausar a fila” segura os envios da sua incorporadora até “Retomar a fila”. O limite de chamadas por hora é da conta da D4Sign e quem ajusta é a equipe do Gestor SV.',
        ],
        dica: '“Atualizar status” também gasta chamadas da mesma cota: com contratos na fila, use só quando precisar.',
      },
      {
        titulo: 'Painel de assinaturas', papeis: EQUIPE,
        passos: [
          'No menu, abra Vendas › Contratos e clique na aba “Assinaturas”.',
          'Os quadros mostram quantos contratos estão em assinatura, quantos estão parados há 2 dias ou mais, quantos já foram assinados (com o tempo médio) e quantos estão montados sem envio.',
          'As colunas mostram em quem cada contrato está parado: Comprador (inclui cônjuge e representantes), Imobiliária, Incorporadora, Testemunhas e Assinado. Em cada coluna, o contrato que entrou por último na etapa fica em cima e o mais antigo, embaixo.',
          'Cada cartão mostra a unidade, o cliente, a imobiliária, uma barrinha por assinante (verde: assinou; laranja: é a vez dele), quem falta e há quantos dias está parado. Em vermelho, os parados há 2 dias ou mais.',
          'O painel se atualiza sozinho com o aviso da D4Sign. Se alguma assinatura demorar a aparecer, clique em “Atualizar status” no topo: o sistema consulta a D4Sign para todos os envelopes em assinatura (uma consulta por envelope; a D4Sign limita as consultas por hora).',
          'O aviso depois de “Atualizar status” mostra quantas assinaturas a D4Sign registra. Se aparecer um assinante que “não corresponde a ninguém da lista”, ele foi trocado ou incluído direto na D4Sign com nome e e-mail diferentes: confira no painel da D4Sign.',
          'Clique no cartão para abrir o contrato e usar “Reenviar” ou “Atualizar status”. Use a busca para achar por cliente, unidade, imobiliária ou proposta, e “Mostrar cancelados” para ver os envelopes cancelados.',
        ],
        dica: 'O painel usa o retorno automático da D4Sign e não gasta chamadas da API ao abrir.',
      },
      {
        titulo: 'Relatório de assinaturas', papeis: EQUIPE,
        passos: [
          'Em “Assinaturas”, abra a aba “Relatório de assinaturas”.',
          'Filtre a imobiliária, clique nas unidades que quer ver (sem nenhuma marcada, entram todas) e escolha a situação: todas, só quem assinou ou só quem falta assinar.',
          'Cada linha é um assinante: imobiliária, unidade, cliente, situação do envelope (com quantos já assinaram), papel, nome e e-mail, e se assinou (com data e hora) ou falta assinar.',
          'Clique em “Exportar CSV” para levar a tabela filtrada para o Excel.',
        ],
      },
      {
        titulo: 'Cancelar contrato (cliente desistiu)', papeis: EQUIPE,
        passos: [
          'Abra o contrato em Contratos e, no fim da tela, clique em “Cancelar contrato”.',
          'Escreva o motivo e confirme. Se houver envelope em assinatura, ele é cancelado na D4Sign (os assinantes são avisados); envelope montado e não enviado é descartado.',
          'Os documentos emitidos e a proposta da unidade ficam cancelados. A unidade continua como está no espelho: para liberá-la, mude o status no espelho.',
          'Se o cliente voltar atrás, abra a proposta cancelada em Propostas e clique em “Reabrir proposta”.',
          'Na lista de Contratos, use os filtros de situação (Em andamento, A iniciar, Em conferência, Emitido, Envelope montado, Contrato enviado, Contrato assinado, Cancelado, Todos) para encontrar cada contrato.',
        ],
      },
      {
        titulo: 'Configuração (Empreendimento)', papeis: ['admin'],
        itens: [
          'Dados para contrato: dados da incorporadora, do empreendimento, signatários e testemunhas.',
          'Quadro de áreas: importe a planilha (xlsx ou csv) com as áreas de cada unidade. Para completar o que já foi enviado, clique em “Baixar dados atuais”: a planilha vem no mesmo formato, com as unidades do espelho ainda sem áreas no fim; complete e importe de novo (a importação substitui o quadro inteiro).',
          'Modelos do contrato: baixe o modelo atual, envie o Word do jurídico com os marcadores ou volte ao padrão. A lista de marcadores fica na mesma tela.',
          'Documentos fixos do contrato: memorial, plantas, convenção e outros iguais para todas as vendas, na ordem em que entram no envelope.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'leads', modulo: 'leads', titulo: 'Leads das campanhas', papeis: TODOS,
    resumo: 'Leads do Meta chegam pela planilha, são distribuídos por rodízio e acompanhados até virar pasta ou ser perdidos (com motivo).',
    responsabilidades: {
      corretor: [
        'Assumir o lead dentro do prazo (padrão: 15 minutos em horário comercial).',
        'Fazer o primeiro contato logo e registrar cada contato e etapa.',
        'Criar a pasta quando o cliente avançar, ou marcar como perdido com o motivo correto.',
      ],
      imobiliaria: [
        'Manter atualizada a lista de corretores que recebem leads (aba Rodízio).',
        'Cobrar o atendimento e redirecionar leads dentro da equipe quando preciso.',
      ],
      vendas: ['Distribuir os leads que ficam sem corretor e acompanhar os indicadores de atendimento.'],
      admin: ['Definir as cotas por imobiliária e as regras do rodízio, e manter a ligação com a planilha do Meta.'],
    },
    blocos: [
      {
        titulo: 'Como o lead chega até você', papeis: TODOS,
        itens: [
          'O formulário do Meta grava o lead numa planilha do Google. A cada minuto, o sistema traz os leads novos.',
          'Primeiro, o lead vai para a imobiliária que está mais abaixo da sua cota. Dentro dela, vai para o corretor da lista que está há mais tempo sem receber.',
          'O corretor recebe um e-mail e o lead aparece em Leads, com o prazo para assumir.',
          'Se o prazo acabar, o lead vai para o próximo corretor da mesma imobiliária; depois, para outra imobiliária. Após o limite de tentativas, fica com a Sec. Vendas.',
          'Cliente que volta (mesmo telefone ou e-mail) vai direto para o corretor que já o atendeu.',
          'Fora do horário comercial, o lead chega, mas o prazo só começa a contar na abertura.',
        ],
      },
      {
        titulo: 'Atender um lead', papeis: ['corretor', 'imobiliaria', ...EQUIPE],
        passos: [
          'Abra o lead e clique em “Assumir lead”. Só então aparecem telefone e e-mail.',
          'Fale com o cliente (botões de WhatsApp, ligação e e-mail) e clique em “Registrar contato”, com o canal e um resumo da conversa.',
          'Avance as etapas: Em atendimento → Visita agendada → Visita realizada → Proposta.',
          'Cliente avançou? Clique em “Criar pasta com este cliente”: a pasta já vem com nome, telefone e e-mail, e o lead vira “Virou pasta” ao salvar.',
          'Não avançou? Escolha o motivo da perda (sem interesse, preço, renda ou crédito, localização, comprou outro imóvel, só pesquisando, contato inválido, não atende, duplicado ou outro) e marque como perdido.',
        ],
        atencao: 'Se você não registrar o primeiro contato no prazo (padrão: 2 horas), o gestor da imobiliária é avisado. Pasta criada com o mesmo telefone ou e-mail do lead converte o lead sozinha.',
      },
      {
        titulo: 'Rodízio da imobiliária', papeis: ['imobiliaria'],
        passos: [
          'Em Leads, abra a aba “Rodízio”.',
          'Ligue (“Recebe”) os corretores que devem receber leads e desligue quem estiver de férias ou fora do plantão.',
          'Para mandar um lead a outro corretor da equipe, abra o lead e use “Redirecionar”.',
        ],
      },
      {
        titulo: 'Leads sem corretor e redistribuição', papeis: EQUIPE,
        passos: [
          'Filtre por “Aguardando Sec. Vendas” no topo da lista.',
          'Abra o lead e escolha o corretor em “Distribuir este lead”, ou use “Devolver ao rodízio” para recomeçar as tentativas.',
          'Lead perdido ou convertido pode ser reaberto se necessário.',
        ],
        dica: 'Os indicadores mostram o tempo médio para assumir, quantos viraram pasta e os principais motivos de perda, com filtro por campanha, imobiliária e período.',
      },
      {
        titulo: 'Cotas e regras (administrador)', papeis: ['admin'],
        itens: [
          'Rodízio → Cotas por imobiliária: peso de cada uma (ex.: 2, 1, 1). Cota zero não recebe. A tabela mostra o % previsto e o % real.',
          'Configuração e planilha → Regras: prazo para assumir, prazo para o primeiro contato, tentativas antes da Sec. Vendas, dias em que o cliente fica com o mesmo corretor, horário comercial (ou plantão 24h) e quem recebe os leads sem corretor.',
          'Avisos por e-mail: preencha o remetente validado na Brevo. A chave da Brevo fica no Cloudflare (segredo BREVO_API_KEY).',
          'Planilha do Meta: copie o código do script e instale na planilha (Extensões → Apps Script → função “instalar”). “Gerar nova chave” invalida o script antigo.',
          'Com o módulo desligado, só o administrador vê Leads.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'portal', modulo: 'portal', titulo: 'Portal do Corretor', papeis: TODOS,
    resumo: 'Os materiais de venda do empreendimento, organizados por categoria, e o simulador de pagamento.',
    responsabilidades: {
      vendas: ['Manter os materiais atualizados (book, ficha técnica, imagens, plantas, vídeos, regras da premiação).'],
      corretor: ['Usar sempre a versão mais recente dos materiais do portal com os clientes.'],
    },
    blocos: [
      {
        titulo: 'Categorias',
        itens: ['Book e apresentações', 'Ficha técnica', 'Fotos do decorado', 'Imagens do empreendimento', 'Materiais de apoio', 'Material para redes sociais', 'Plantas', 'Regras da premiação', 'Simulador', 'Tour virtual', 'Vídeos'],
      },
      {
        titulo: 'Baixar materiais', papeis: PARCEIROS,
        texto: 'Abra a categoria e use Visualizar, Baixar ou Abrir (links). Em galerias, “Baixar tudo (.zip)” leva todas as imagens de uma vez. Os downloads ficam registrados para a equipe.',
      },
      {
        titulo: 'Simulador de pagamento', papeis: TODOS,
        passos: [
          'Abra a categoria Simulador e escolha a posição da unidade.',
          'O fluxo padrão aparece montado; ajuste parcelas e percentuais com o cliente.',
          'Use “Baixar imagem” para enviar a simulação ao cliente. Os valores são estimados, sem correção.',
        ],
        dica: 'A simulação é só uma conversa inicial. A proposta oficial é feita no módulo Propostas.',
      },
      {
        titulo: 'Publicar materiais', papeis: EQUIPE,
        passos: [
          'Abra a categoria e clique em “Adicionar”.',
          'Envie arquivos (vários de uma vez; cada arquivo vira um item) ou informe um link (YouTube, Vimeo, tour virtual, Google Drive).',
          'Edite título e descrição, ou remova o item (os parceiros deixam de ver).',
          'Em “Registros de downloads”, veja quem baixou o quê e quando, e exporte em PDF.',
        ],
        dica: 'No simulador, o administrador usa “Configurar cenários” para definir preços, captação mínima e o fluxo padrão de cada cenário. Sem cenários cadastrados, o simulador fica vazio.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'rodadas', modulo: 'rodadas', titulo: 'Rodadas de negócios', papeis: TODOS,
    resumo: 'Eventos com vagas limitadas, em que os corretores confirmam os clientes convidados.',
    responsabilidades: {
      vendas: ['Criar as rodadas, escolher as imobiliárias convidadas, anexar o convite e controlar a presença no dia.'],
      corretor: ['Confirmar os seus clientes dentro do prazo e enviar o convite a eles.'],
      imobiliaria: ['Acompanhar as confirmações da imobiliária.'],
    },
    blocos: [
      {
        titulo: 'Confirmar um cliente', papeis: PARCEIROS,
        passos: [
          'Abra a rodada liberada para a sua imobiliária.',
          'Clique em “Confirmar cliente” e informe o nome completo do cliente (e o telefone, se tiver).',
          'O cliente pode levar acompanhantes: no máximo 3 pessoas contando com ele, todas com nome e sobrenome.',
          'Depois da confirmação, baixe o convite e envie ao cliente.',
        ],
        atencao: 'Quando as vagas acabam ou as confirmações são encerradas, só a Sec. Vendas consegue incluir alguém.',
      },
      {
        titulo: 'Criar e gerenciar rodadas', papeis: EQUIPE,
        passos: [
          'Clique em “Nova rodada”: nome, data e hora, limite de pessoas e imobiliárias convidadas (ou todas).',
          'Anexe o convite (imagem ou PDF). Ele fica disponível para quem tem cliente confirmado.',
          'Abra ou encerre as confirmações quando quiser. Para abrir mais vagas, edite o limite.',
          'No dia, marque a presença e baixe a planilha ou o PDF dos participantes.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'sugestoes', modulo: 'sugestoes', titulo: 'Sugestões de melhoria', papeis: TODOS,
    resumo: 'Envie ideias, erros e dúvidas sobre o sistema e acompanhe cada uma como um chamado, com status e resposta.',
    responsabilidades: {
      corretor: ['Contar o que atrapalha ou o que ajudaria no dia a dia, com print quando for erro.'],
      imobiliaria: ['Contar o que atrapalha ou o que ajudaria no dia a dia, com print quando for erro.'],
      vendas: ['Registrar aqui os ajustes que a equipe e os parceiros pedirem, para nada se perder.'],
      admin: ['O responsável pelas sugestões analisa cada uma, muda o status e responde.'],
    },
    blocos: [
      {
        titulo: 'Enviar uma sugestão',
        passos: [
          'Em qualquer tela, clique em “Sugerir melhoria”, no rodapé do menu (ou no botão de mesmo nome na tela Sugestões).',
          'Escolha o tipo: “Melhoria” (uma ideia), “Erro” (algo que não funcionou) ou “Dúvida”.',
          'Escreva o que você sugere. Se ajudar, clique em “Anexar print” ou cole a imagem com Ctrl+V (até 10 MB).',
          'Clique em “Enviar sugestão”. A tela em que você estava, o seu nome e a sua imobiliária vão junto, sem precisar escrever.',
        ],
      },
      {
        titulo: 'Acompanhar as suas sugestões',
        passos: [
          'Clique em “Minhas sugestões”, no rodapé do menu. Cada sugestão tem um número (#12) e o status: Nova, Em análise ou Feita, com a data de cada etapa.',
          'Quando houver resposta, ela aparece logo abaixo da sugestão. Enquanto você não abrir, o menu mostra um número ao lado de “Minhas sugestões”.',
          'Você vê só as sugestões que você enviou.',
        ],
      },
      {
        titulo: 'Responder as sugestões (responsável)', papeis: ['admin'],
        passos: [
          'Só o usuário definido como responsável pelas sugestões vê todas e responde. Para ele, o menu mostra “Sugestões recebidas”, com o número de novas.',
          'Em “Recebidas”, filtre por “Nova”, “Em análise” ou “Feita”. Cada sugestão mostra quem enviou, a imobiliária, a tela e o print (“Ver print”).',
          'Escolha o status, escreva a resposta e clique em “Salvar”. Quem enviou vê a resposta em “Minhas sugestões”. Para corrigir depois, use “Mudar status ou resposta”.',
          'Os demais administradores não veem as sugestões dos outros: veem só as que eles mesmos enviaram.',
        ],
      },
    ],
  },
  // =========================================================================
  {
    id: 'treinamentos', modulo: 'treinamentos', titulo: 'Treinamentos', papeis: TODOS,
    resumo: 'Agenda de turmas de treinamento, com inscrição, presença e relatórios.',
    responsabilidades: {
      corretor: ['Inscrever-se em um horário e comparecer.'],
      imobiliaria: ['Garantir que os corretores da imobiliária façam o treinamento.'],
      vendas: ['Montar os horários, abrir e encerrar inscrições e registrar a presença.'],
    },
    blocos: [
      {
        titulo: 'Inscrever-se', papeis: PARCEIROS,
        passos: [
          'Escolha um horário com vaga e clique em “Inscrever-me”. Cada pessoa fica em um único horário.',
          'Para trocar, cancele a inscrição atual e escolha outro horário.',
        ],
        atencao: 'Depois que a presença é confirmada, a inscrição não pode mais ser cancelada.',
      },
      {
        titulo: 'Inscritos da imobiliária', papeis: ['imobiliaria'],
        texto: 'A imobiliária vê quais corretores se inscreveram e em qual horário.',
      },
      {
        titulo: 'Configurar e conduzir', papeis: EQUIPE,
        passos: [
          'Em “Configurar horários”, informe o dia, o primeiro e o último horário, o intervalo e as pessoas por turma. O sistema cria as turmas.',
          'Inclua pessoas manualmente (com ou sem login) e marque a presença.',
          'Encerre ou reabra as inscrições.',
          'Baixe o relatório do dia ou o consolidado em PDF.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'tabela-vendas', modulo: 'tabela', titulo: 'Tabela de vendas', papeis: TODOS,
    resumo: 'Preços, captações e vigência das tabelas usadas nas propostas e no PDF.',
    responsabilidades: {
      admin: ['Montar cada tabela (preços e captações) e decidir quando ela passa a valer.'],
      vendas: ['Conferir a tabela vigente e a próxima antes da virada.'],
      corretor: ['Usar sempre a tabela vigente; rascunhos em tabela encerrada precisam ser atualizados antes de enviar.'],
    },
    blocos: [
      {
        titulo: 'Montar uma tabela', papeis: ['admin'],
        passos: [
          'Em Tabela de vendas, clique em “Nova tabela” (pode copiar a vigente e aplicar um reajuste em todas as unidades).',
          'Na aba “Captações”, cadastre até 3 captações com as séries (ato, sinal, mensais, semestrais…) e clique em “Salvar captações”.',
          'Clique em “Baixar arquivo base”, preencha o preço e a captação de cada unidade e use “Carregar arquivo”.',
          'Para corrigir parte das unidades, use o reajuste: informe o % e clique em “Aplicar”.',
        ],
        dica: 'A quantidade de parcelas é recalculada sozinha pela data da venda e pela entrega; semestrais e anuais vão até um mês antes da entrega.',
      },
      {
        titulo: 'Colocar em vigor', papeis: ['admin'],
        itens: [
          '“Ativar agora”: a tabela passa a valer na hora e a anterior é encerrada.',
          '“Agendar”: escolha o dia; ela passa a valer à 0h (Brasília). Até lá, a atual continua valendo e a nova fica para consulta.',
        ],
      },
      {
        titulo: 'Consultar',
        texto: 'A tabela vigente aparece em destaque; havendo uma agendada, ela pode ser consultada antes da virada. O PDF da tabela é gerado a partir da tabela vigente.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'escolha-unidades', modulo: 'escolha', titulo: 'Escolha de unidades (fila)', papeis: ['admin', 'vendas'],
    resumo: 'Ordem em que as pastas aprovadas escolhem unidade, com uma fila por empreendimento.',
    blocos: [
      {
        titulo: 'Montar a fila',
        passos: [
          'Em Escolha de unidades, ajuste o tamanho dos lotes e o tempo de cada um e clique em “Salvar”.',
          'Clique em “Montar / completar fila” para trazer as pastas aprovadas.',
          'Use as setas para subir ou descer uma pasta e o “x” para tirá-la da fila.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'meeting', modulo: 'meeting', titulo: 'Meeting (recepção do evento)', papeis: [...EQUIPE, 'recepcao'],
    resumo: 'Lista de convidados e confirmação de presença na entrada do evento.',
    responsabilidades: {
      recepcao: ['Confirmar a chegada de cada convidado e incluir na hora quem não está na lista.'],
      vendas: ['Acompanhar a presença e emitir a lista final por imobiliária.'],
    },
    blocos: [
      {
        titulo: 'Na entrada',
        passos: [
          'Busque o convidado pelo nome na aba “Aguardando” e clique em “Confirmar”.',
          'Não está na lista? Use “Incluir pessoa”: nome, imobiliária (ou autônomo, ou cadastre uma nova) e telefone. A pessoa entra já confirmada.',
          'Para corrigir dados de alguém, use “Editar dados do convidado”.',
        ],
      },
      {
        titulo: 'Número de presença e sorteio',
        passos: [
          'Cada presença confirmada recebe um número, em ordem, começando em 1.',
          'No fim do evento, clique em “Sorteio”: abre a tela cheia para o telão.',
          'Escreva o prêmio (opcional) e clique em “Sortear”. O sistema escolhe entre os presentes que ainda não ganharam.',
          'Se a pessoa não estiver no salão, clique em “Não está presente, sortear de novo”.',
        ],
      },
      {
        titulo: 'Relatório', papeis: EQUIPE,
        texto: '“Lista de presença (PDF)” traz os convidados na lista, quantos compareceram, os incluídos na hora e a presença por imobiliária, com o horário de chegada.',
      },
    ],
  },

  // =========================================================================
  {
    id: 'corretores', modulo: 'corretores', titulo: 'Corretores da imobiliária', papeis: ['imobiliaria'],
    resumo: 'Os logins dos corretores da sua imobiliária.',
    responsabilidades: {
      imobiliaria: ['Criar o acesso de cada corretor e remover quem sair da imobiliária.'],
    },
    blocos: [
      {
        titulo: 'Criar o acesso de um corretor',
        passos: [
          'Em Corretores, clique em “Novo corretor” e informe o e-mail (e o nome, se quiser).',
          'O sistema mostra uma senha provisória uma única vez. Envie ao corretor por um canal seguro.',
          'No primeiro acesso, ele cria a senha própria e completa nome, CPF e CRECI.',
        ],
      },
      {
        titulo: 'Senha e remoção',
        itens: [
          '“Nova senha” gera outra senha provisória (o acesso anterior deixa de valer).',
          '“Remover” tira o acesso na hora. As pastas que ele criou continuam com a imobiliária.',
          'Cada corretor vê só as pastas atribuídas a ele; você vê as de todos.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'imobiliarias', modulo: 'imobiliarias', titulo: 'Imobiliárias e logins', papeis: ['admin'],
    resumo: 'Cadastro das imobiliárias parceiras, aprovação de pedidos de acesso e todos os logins do sistema.',
    responsabilidades: {
      admin: ['Aprovar ou recusar os pedidos de cadastro, criar logins da equipe e desativar acessos de quem sair.'],
    },
    blocos: [
      {
        titulo: 'Pedidos de cadastro',
        passos: [
          'Compartilhe o link de cadastro (botão “Copiar link”) com os donos de imobiliária.',
          'O pedido aparece em “Solicitações”. Confira CNPJ, CRECI e o responsável.',
          'Aprovar: cadastre como nova imobiliária ou vincule a uma já existente. O responsável entra com a senha que criou.',
          'Recusar: escreva o motivo. O responsável vê o motivo e pode corrigir e enviar de novo.',
        ],
      },
      {
        titulo: 'Responsável da imobiliária',
        texto: 'O responsável é o login que assina pela imobiliária na Carta Proposta, na Intermediação e no envelope da D4Sign. A lista mostra o responsável de cada imobiliária; “Sem responsável” aparece em amarelo.',
        passos: [
          'Em Imobiliárias e logins, clique em “Dados” na imobiliária.',
          'Em “Responsável (assina pela imobiliária)”, escolha o login em “Login do responsável” (os logins daquela imobiliária).',
          'Confira ou corrija o nome completo, o CPF e o CRECI PF do responsável e clique em “Salvar”.',
          'Se a imobiliária ainda não tem login, crie em “Novo login” com o perfil Imobiliária e volte para escolher.',
        ],
      },
      {
        titulo: 'Logins',
        itens: [
          'Novo login: escolha o perfil (Administrador, Sec. Vendas, Imobiliária, Corretor ou Recepcionista). A senha provisória aparece uma única vez.',
          'Imobiliária vê todas as pastas dela; corretor vê as atribuídas a ele; recepcionista só o Meeting.',
          '“Nova senha” gera outra senha provisória. “Remover” tira o acesso na hora; pastas e histórico continuam guardados.',
          'Para trocar o perfil (por exemplo, de Sec. Vendas para Administrador, ou um corretor que mudou de imobiliária), clique em “Dados” no login, escolha o novo “Perfil” (e a “Imobiliária”, se for Imobiliária ou Corretor) e salve. Vale no próximo acesso da pessoa. Ninguém troca o próprio perfil.',
          'Desativar uma imobiliária tira o acesso dela e dos corretores, sem apagar dados.',
        ],
      },
    ],
  },

  // =========================================================================
  {
    id: 'empreendimento', modulo: 'empreendimento', titulo: 'Empreendimento (configurações)', papeis: ['admin'],
    resumo: 'Nome, identidade visual, módulos ligados, Pix do sinal e configurações de contrato.',
    blocos: [
      {
        titulo: 'Identidade e módulos',
        itens: [
          'Nome do empreendimento, cidade, cores, fonte, logos e imagem do login. As mudanças aparecem no painel e na TV.',
          'Limite de unidades por pasta: quantas unidades uma mesma pasta pode ter ao mesmo tempo (reserva, proposta, contrato ou venda). Vazio = sem limite. Quem tentar passar do limite, no espelho, no funil ou ao enviar a proposta, recebe o aviso.',
          'Módulos: ligue ou desligue cada parte do sistema. Desligar só tira do menu; nenhum dado é apagado. Aparecem só os módulos ligados para a sua empresa; para incluir outro, fale com a equipe do Gestor SV.',
          'Propostas e Leads desligados continuam visíveis só para o administrador, para configurar e testar.',
        ],
      },
      {
        titulo: 'Pix do sinal',
        itens: [
          'Comprovante anexado: o corretor anexa o comprovante na pasta.',
          'Pix gerado pelo sistema (só aparece se estiver ligado para a sua empresa): a pasta gera o Pix com valor e validade definidos aqui, e o recibo entra sozinho ao pagar. Depende da integração com o banco.',
        ],
      },
      {
        titulo: 'Contratos',
        texto: 'Dados para contrato, quadro de áreas, modelos em Word e documentos fixos. Veja o capítulo “Contratos e assinatura”.',
      },
    ],
  },
];
