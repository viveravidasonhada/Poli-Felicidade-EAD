/**
 * ==============================================================================
 * FASE 3A: BIBLIOTECA GLOBAL DE CONTEÚDOS ATÔMICOS REUTILIZÁVEIS
 * ==============================================================================
 * Um conteúdo (vídeo, áudio, meditação, prática, PDF, live) pode ser
 * reutilizado em múltiplas experiências sem duplicação no banco.
 * ==============================================================================
 */

import type { Content, ContentType } from '../../src/types/ecosystem.js';

export const SEED_CONTENTS: Content[] = [
  {
    id: 1001,
    title: 'Vídeo de Abertura: Seja Muito Bem-Vinda à Sua Transformação',
    description: 'Boas-vindas e alinhamento de intenções para o ciclo de autocuidado e presença.',
    content_type: 'video',
    media_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    media_duration_seconds: 720,
    is_free_preview: true,
    text_body: '## Bem-vinda à sua nova caminhada\n\nNesta primeira aula, vamos alinhar as intenções. Reserve um caderno e um copo de água.',
    created_at: new Date(Date.now() - 3600000 * 24 * 30).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 1002,
    title: 'Meditação Guiada: Conexão com Seu Centro & Respiração Serena',
    description: 'Uma meditação suave de 10 minutos para acalmar a mente agitada.',
    content_type: 'meditation',
    media_url: '',
    media_duration_seconds: 600,
    is_free_preview: false,
    text_body: 'Feche os olhos e respire lentamente em 4 tempos...',
    created_at: new Date(Date.now() - 3600000 * 24 * 30).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 1003,
    title: 'Prática Diária: O Caderno das Intenções Claras',
    description: 'Exercício reflexivo diário de autoafirmação e limites amorosos.',
    content_type: 'practice',
    media_duration_seconds: 400,
    is_free_preview: false,
    text_body: '### Exercício de Ativação Diária\n\n1. **Eu sou grata por:** reconhecer minha força hoje.\n2. **Eu me permito:** soltar a pressa.',
    created_at: new Date(Date.now() - 3600000 * 24 * 30).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 1004,
    title: 'Vídeo: Como Desatar os Nós do Passado com Autoamor',
    description: 'Compreenda a raiz dos medos inconscientes e estabeleça limites com gentileza.',
    content_type: 'video',
    media_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    media_duration_seconds: 1200,
    is_free_preview: false,
    created_at: new Date(Date.now() - 3600000 * 24 * 25).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 1005,
    title: 'Caderno Terapêutico: Guia de Autoestima e Limites (PDF)',
    description: 'Material complementar ilustrado para download.',
    content_type: 'pdf',
    attachment_url: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
    media_duration_seconds: 300,
    is_free_preview: false,
    created_at: new Date(Date.now() - 3600000 * 24 * 25).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 2001,
    title: 'Meditação da Manhã Serena: Começando o Dia em Paz',
    description: 'Visualização dourada para clareza matinal.',
    content_type: 'meditation',
    media_duration_seconds: 480,
    is_free_preview: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 20).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 2002,
    title: 'Frequência 528Hz: Cura Emocional e Amor Incondicional',
    description: 'Áudio terapêutico sintonizado na frequência de restauração celular.',
    content_type: 'audio',
    media_duration_seconds: 900,
    is_free_preview: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 20).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 2003,
    title: 'Meditação Noturna: Soltando as Cargas do Dia & Sono Reparador',
    description: 'Relaxamento progressivo do corpo e desaceleração mental para a noite.',
    content_type: 'meditation',
    media_duration_seconds: 720,
    is_free_preview: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 20).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 3001,
    title: 'Aula Especial: A Sobrecarga Invisível da Mulher Moderna',
    description: 'Identifique os ladrões de energia mental e recupere seu tempo livre.',
    content_type: 'video',
    media_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    media_duration_seconds: 900,
    is_free_preview: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 18).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 3002,
    title: 'Prática: O Ritual da Desconexão Consciente (15 Minutos)',
    description: 'Passo a passo para desligar os aparelhos digitais e voltar para si.',
    content_type: 'practice',
    media_duration_seconds: 600,
    is_free_preview: false,
    created_at: new Date(Date.now() - 3600000 * 24 * 18).toISOString(),
    updated_at: new Date().toISOString(),
  }
];
