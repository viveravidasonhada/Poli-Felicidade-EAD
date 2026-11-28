export const SEED_EXPERIENCES = [
  {
    id: 1,
    slug: 'jornada-florescer',
    title: 'Jornada Florescer — Autoconhecimento, Propósito e Autoestima',
    description: 'Um percurso transformador de autodescoberta e reconexão feminina. Aprenda a honrar sua história, curar velhas feridas e expressar seu verdadeiro potencial no mundo.',
    type: 'journey',
    thumbnail_url: '/poli_writing.png',
    access_level: 'paid',
    status: 'published',
    price: 497,
    compare_at_price: 997,
    instructor_name: 'Poli Felicidade',
    duration: '21 Dias de Transformação',
    modules: [
      {
        id: 101,
        title: 'Módulo 1: O Despertar da Consciência Feminina',
        order_index: 1,
        lessons: [
          {
            id: 1001,
            module_id: 101,
            title: 'Vídeo de Abertura: Seja Muito Bem-Vinda à Sua Jornada',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: '## Bem-vinda à sua nova caminhada\n\nNesta primeira aula, vamos alinhar as intenções para os próximos 21 dias. Reserve um caderno de anotações e um copo de água.\n\n* Permita-se vivenciar cada etapa com calma e gentileza.\n* O florescer é um processo natural e contínuo.',
            media_duration_seconds: 720,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 1002,
            module_id: 101,
            title: 'Meditação Guiada: Conexão com Seu Centro & Respiração Serena',
            content_type: 'meditation',
            media_url: '',
            content: 'Uma meditação suave de 10 minutos para acalmar a mente agitada e ancorar a sua presença no momento agora.',
            media_duration_seconds: 600,
            is_free_preview: false,
            order_index: 2,
          },
          {
            id: 1003,
            module_id: 101,
            title: 'Prática Diária: O Caderno das Intenções Claras',
            content_type: 'practice',
            content: '### Exercício de Ativação Diária\n\nHoje você vai escrever três frases poderosas sobre a mulher que você escolhe ser.\n\n1. **Eu sou grata por:** reconhecer minha força hoje.\n2. **Eu me permito:** soltar a necessidade de agradar a todos.\n3. **Minha intenção para hoje é:** respirar com presença antes de reagir.',
            media_duration_seconds: 400,
            is_free_preview: false,
            order_index: 3,
          }
        ]
      },
      {
        id: 102,
        title: 'Módulo 2: Curando Feridas Emocionais e Resgatando o Brilho',
        order_index: 2,
        lessons: [
          {
            id: 1004,
            module_id: 102,
            title: 'Vídeo: Como Desatar os Nós do Passado com Autoamor',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Compreenda a raiz dos medos inconscientes e aprenda a estabelecer limites com carinho e firmeza.',
            media_duration_seconds: 1200,
            is_free_preview: false,
            order_index: 4,
          },
          {
            id: 1005,
            module_id: 102,
            title: 'Caderno Terapêutico: Guia de Autoestima (PDF)',
            content_type: 'pdf',
            attachment_url: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
            content: 'Baixe o caderno complementar para realizar as reflexões guiadas em família ou nos seus momentos a sós.',
            media_duration_seconds: 300,
            is_free_preview: false,
            order_index: 5,
          }
        ]
      }
    ]
  },
  {
    id: 2,
    slug: 'santuario-meditacoes',
    title: 'Santuário de Meditações Guiadas & Frequências Sonoras',
    description: 'Coleção completa e contínua de meditações em áudio para alívio do estresse, sono reparador, alinhamento dos chakras e frequências terapêuticas (432Hz e 528Hz).',
    type: 'library',
    thumbnail_url: '/poli_laptop.png',
    access_level: 'free_registered',
    status: 'published',
    price: 0,
    instructor_name: 'Poli Felicidade',
    duration: 'Acesso Livre para Membros',
    modules: [
      {
        id: 201,
        title: 'Meditações Matinais de Ativação e Calmaria',
        order_index: 1,
        lessons: [
          {
            id: 2001,
            module_id: 201,
            title: 'Meditação da Manhã Serena: Começando o Dia em Paz',
            content_type: 'meditation',
            content: 'Respire fundo e visualize uma luz dourada banhando cada célula do seu corpo antes de levantar da cama.',
            media_duration_seconds: 480,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 2002,
            module_id: 201,
            title: 'Frequência 528Hz: Cura Emocional e Amor Incondicional',
            content_type: 'audio',
            content: 'Frequência pura sintonizada para restauração do bem-estar e expansão da energia cardíaca.',
            media_duration_seconds: 900,
            is_free_preview: true,
            order_index: 2,
          }
        ]
      },
      {
        id: 202,
        title: 'Meditações Noturnas para Sono Profundo',
        order_index: 2,
        lessons: [
          {
            id: 2003,
            module_id: 202,
            title: 'Soltando as Cargas do Dia & Relaxamento Muscular',
            content_type: 'meditation',
            content: 'Entregue o dia que passou com gratidão e relaxe todo o corpo da cabeça aos pés.',
            media_duration_seconds: 720,
            is_free_preview: true,
            order_index: 3,
          }
        ]
      }
    ]
  },
  {
    id: 3,
    slug: 'imersao-mulher-plena',
    title: 'Imersão Mulher Plena — 7 Dias de Desintoxicação Mental',
    description: 'Uma imersão intensiva e prática para esvaziar a mente da sobrecarga invisível e renovar suas energias para viver com leveza e clareza.',
    type: 'immersion',
    thumbnail_url: '/poli_writing.png',
    access_level: 'paid',
    status: 'published',
    price: 297,
    compare_at_price: 597,
    instructor_name: 'Poli Felicidade',
    duration: '7 Dias Intensivos',
    modules: [
      {
        id: 301,
        title: 'Ciclo de Desaceleração e Presença',
        order_index: 1,
        lessons: [
          {
            id: 3001,
            module_id: 301,
            title: 'Aula 1: A Sobrecarga Invisível da Mulher Moderna',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Entenda por que você se sente cansada mesmo dormindo e como quebrar o ciclo da pressa constante.',
            media_duration_seconds: 900,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 3002,
            module_id: 301,
            title: 'Prática: O Ritual da Desconexão Consciente',
            content_type: 'practice',
            content: 'Técnica de 15 minutos para desligar estímulos digitais e reconectar com seus sentidos.',
            media_duration_seconds: 600,
            is_free_preview: false,
            order_index: 2,
          }
        ]
      }
    ]
  },
  {
    id: 4,
    slug: 'mentoria-despertar',
    title: 'Mentoria Despertar Feminino — Encontros e Direcionamento',
    description: 'Acompanhamento próximo com encontros ao vivo, estudo de casos reais, direcionamento pessoal e comunidade de apoio mútuo.',
    type: 'mentorship',
    thumbnail_url: '/poli_laptop.png',
    access_level: 'paid',
    status: 'published',
    price: 997,
    compare_at_price: 1800,
    instructor_name: 'Poli Felicidade',
    duration: '6 Meses de Acompanhamento',
    modules: [
      {
        id: 401,
        title: 'Gravações dos Encontros de Mentoria',
        order_index: 1,
        lessons: [
          {
            id: 4001,
            module_id: 401,
            title: 'Encontro 01: Identidade, Posicionamento e Autoestima',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Replay do encontro de alinhamento com as mentoradas da turma.',
            media_duration_seconds: 3600,
            is_free_preview: false,
            order_index: 1,
          },
          {
            id: 4002,
            module_id: 401,
            title: 'Guia de Exercícios e Metas da Mentoria (PDF)',
            content_type: 'pdf',
            attachment_url: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
            content: 'Plano de ação e metas para o semestre.',
            media_duration_seconds: 300,
            is_free_preview: false,
            order_index: 2,
          }
        ]
      }
    ]
  },
  {
    id: 5,
    slug: 'retiro-digital-calmaria',
    title: 'Retiro Digital da Calmaria Interior & Presença',
    description: 'Um final de semana de imersão no silêncio, nutrição da alma e conexão consigo mesma, no conforto da sua própria casa.',
    type: 'retreat',
    thumbnail_url: '/poli_writing.png',
    access_level: 'paid',
    status: 'published',
    price: 397,
    compare_at_price: 797,
    instructor_name: 'Poli Felicidade',
    duration: 'Fim de Semana Imersivo',
    modules: [
      {
        id: 501,
        title: 'Sábado: O Silêncio Restaurador',
        order_index: 1,
        lessons: [
          {
            id: 5001,
            module_id: 501,
            title: 'Boas-Vindas ao Retiro: Preparando o Seu Santuário em Casa',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Como organizar seu espaço, chás, incensos e momentos de pausa.',
            media_duration_seconds: 900,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 5002,
            module_id: 501,
            title: 'Meditação Guiada: Aterramento e Soltura de Tensões',
            content_type: 'meditation',
            content: 'Sintonize a paz profunda e permita que o cansaço acumulado se dissipe.',
            media_duration_seconds: 900,
            is_free_preview: false,
            order_index: 2,
          }
        ]
      }
    ]
  },
  {
    id: 6,
    slug: 'curso-autocuidado-limites',
    title: 'Curso Prático: Autocuidado Sem Culpa e Limites Saudáveis',
    description: 'Aprenda a dizer não sem sentir que está sendo egoísta e aprenda a priorizar sua energia emocional nas relações diárias.',
    type: 'course',
    thumbnail_url: '/poli_laptop.png',
    access_level: 'free_registered',
    status: 'published',
    price: 0,
    instructor_name: 'Poli Felicidade',
    duration: '4 Aulas Práticas',
    modules: [
      {
        id: 601,
        title: 'Módulo Único: A Força do Posicionamento Amoroso',
        order_index: 1,
        lessons: [
          {
            id: 6001,
            module_id: 601,
            title: 'Aula 1: A Diferença entre Autoestima e Egoísmo',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Uma aula fundamental para todas as mulheres que se cobram demais.',
            media_duration_seconds: 1100,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 6002,
            module_id: 601,
            title: 'Prática: Os 3 Círculos de Energia Pessoal',
            content_type: 'practice',
            content: 'Identifique onde sua energia está vazando e trace limites saudáveis hoje.',
            media_duration_seconds: 500,
            is_free_preview: true,
            order_index: 2,
          }
        ]
      }
    ]
  }
];
