/**
 * Armazena os timers de debounce por janela para evitar múltiplas execuções
 * rápidas quando muitas abas são abertas simultaneamente.
 */
const debounceTimers = {};
const DEBOUNCE_DELAY_MS = 300; // Tempo de espera para "acalmar" os eventos

/**
 * Função principal que coordena o agrupamento.
 * Utiliza debounce para performance.
 */
function scheduleOrganization(windowId) {
  // Se já houver uma execução agendada para esta janela, cancela a anterior
  if (debounceTimers[windowId]) {
    clearTimeout(debounceTimers[windowId]);
  }

  // Agenda nova execução
  debounceTimers[windowId] = setTimeout(() => {
    organizeTabsByDomain(windowId);
    delete debounceTimers[windowId];
  }, DEBOUNCE_DELAY_MS);
}

/**
 * Lógica Core de Agrupamento
 */
async function organizeTabsByDomain(windowId) {
  try {
    // 1. Captura: Obtém todas as abas da janela específica
    const tabs = await chrome.tabs.query({ windowId: windowId });

    // Separamos abas fixadas (pinned) das normais. 
    // Boa prática: não mexer na ordem das abas fixadas.
    const pinnedTabs = tabs.filter(tab => tab.pinned);
    const unpinnedTabs = tabs.filter(tab => !tab.pinned);

    // 2. Mapeamento: Agrupa abas não fixadas por domínio
    const groups = {};
    
    unpinnedTabs.forEach(tab => {
      let hostname = getHostname(tab.url);
      
      if (!groups[hostname]) {
        groups[hostname] = [];
      }
      groups[hostname].push(tab);
    });

    // 3. Ordenação: Define a ordem dos domínios pela aba mais recente (maior ID)
    const sortedDomains = Object.keys(groups).sort((a, b) => {
      // Encontra o maior ID (aba mais recente) em cada grupo
      const maxIdA = Math.max(...groups[a].map(t => t.id));
      const maxIdB = Math.max(...groups[b].map(t => t.id));
      // Ordena de forma ascendente: grupos com abas mais novas ficam no final (direita)
      return maxIdA - maxIdB;
    });

    // 4. Movimentação
    // O índice inicial deve ser loga após a última aba fixada
    let nextIndex = pinnedTabs.length;

    for (const domain of sortedDomains) {
      const groupTabs = groups[domain];
      
      // Ordena as abas dentro do grupo pelo ID (antigas -> novas)
      // Garante que a aba recém-criada fique na ponta direita do grupo
      groupTabs.sort((a, b) => a.id - b.id);
      
      const tabIds = groupTabs.map(t => t.id);

      // Otimização: chrome.tabs.move aceita um array de IDs.
      // Isso move o bloco inteiro de uma vez, muito mais eficiente que um loop.
      await chrome.tabs.move(tabIds, { index: nextIndex });
      
      // Atualiza o índice para o próximo grupo
      nextIndex += tabIds.length;
    }
    
    console.log(`Abas da janela ${windowId} organizadas com sucesso.`);

  } catch (error) {
    console.error("Erro ao organizar abas:", error);
  }
}

/**
 * Helper para extrair o domínio limpo
 */
function getHostname(urlStr) {
  try {
    // urls internas do chrome não funcionam bem com new URL() às vezes se incompletas,
    // mas geralmente chrome://extensions é válido para o construtor URL.
    if (!urlStr || !urlStr.startsWith('http')) return 'Outros'; 
    
    const url = new URL(urlStr);
    // Remove 'www.' para agrupar 'www.google.com' com 'google.com'
    return url.hostname.replace(/^www\./, '');
  } catch (e) {
    return 'Outros';
  }
}

// --- Listeners de Eventos ---

// Monitora atualizações (quando o usuário navega para uma nova URL)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  // Só reagimos se a URL mudou ou se o status completou (para garantir título/ícone)
  // Se quiser ser super agressivo, pode usar apenas changeInfo.url
  if (changeInfo.url) {
    scheduleOrganization(tab.windowId);
  }
});

// Monitora criação de novas abas
chrome.tabs.onCreated.addListener((tab) => {
  scheduleOrganization(tab.windowId);
});
