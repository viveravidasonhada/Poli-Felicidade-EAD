import type { ContentType } from '../../src/types/ecosystem.js';
import { isSupabaseNetworkError, markSupabaseUnreachable, isSupabaseConfigured } from './supabaseClient.js';
import { SEED_PRODUCTS, SEED_OFFERS, computeOfferEffectivePrice, isOfferCurrentlyValid } from './commercial.js';

export class DatabaseUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'DATABASE_UNAVAILABLE';

  constructor(
    message = 'Banco de dados Supabase indisponível no momento. Verifique se o projeto Supabase está ativo e se a variável SUPABASE_URL está configurada corretamente.'
  ) {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

export interface StoredExperience {
  id: number;
  slug: string;
  title: string;
  description: string;
  pedagogical_objectives?: string;
  type: string;
  thumbnail_url?: string;
  cover_url?: string;
  access_mode?: 'free' | 'paid' | 'restricted';
  access_level: 'public' | 'free_registered' | 'paid' | 'restricted';
  status: 'draft' | 'published' | 'archived';
  price?: number;
  compare_at_price?: number;
  instructor_name?: string;
  duration?: string;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
  modules_count?: number;
  contents_count?: number;
  modules?: any[];
}

export interface StoredModule {
  id: number;
  experience_id: number;
  title: string;
  description?: string;
  status: 'draft' | 'published' | 'archived';
  drip_days: number;
  order_index: number;
  created_at: string;
  updated_at: string;
  lessons?: any[];
}

export interface StoredContent {
  id: number;
  title: string;
  description?: string;
  content_type: ContentType;
  media_url?: string;
  video_url?: string;
  media_duration_seconds: number;
  attachment_url?: string;
  text_body?: string;
  is_free_preview: boolean;
  status: 'draft' | 'published' | 'archived';
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
  used_in?: any[];
  usage_count?: number;
}

export interface StoredModuleContent {
  id: number;
  module_id: number;
  content_id: number;
  order_index: number;
  created_at: string;
}

function encodeDescriptionMeta(desc?: string, meta?: Record<string, any>): string {
  const clean = (desc || '').replace(/<!--meta:.*?-->/g, '').trim();
  const metaStr = `<!--meta:${JSON.stringify(meta || {})}-->`;
  return clean ? `${clean}\n${metaStr}` : metaStr;
}

function decodeDescriptionMeta(rawDesc?: string): { description: string; meta: Record<string, any> } {
  if (!rawDesc) return { description: '', meta: {} };
  const match = rawDesc.match(/<!--meta:(.*?)-->/);
  if (match) {
    try {
      const meta = JSON.parse(match[1]);
      const cleanDesc = rawDesc.replace(/<!--meta:.*?-->/g, '').trim();
      return { description: cleanDesc, meta };
    } catch {
      // fallback
    }
  }
  return { description: rawDesc, meta: {} };
}

function inferTypeFromTitle(title: string): string {
  const lower = (title || '').toLowerCase();
  if (lower.includes('jornada')) return 'journey';
  if (lower.includes('mentoria')) return 'mentorship';
  if (lower.includes('imersão') || lower.includes('imersao')) return 'immersion';
  if (lower.includes('retiro')) return 'retreat';
  if (lower.includes('treinamento')) return 'training';
  if (lower.includes('programa')) return 'program';
  if (lower.includes('biblioteca') || lower.includes('acervo')) return 'library';
  return 'course';
}

function resolveAccessModeAndLevel(
  accessMode?: string,
  accessLevel?: string
): {
  access_mode: 'free' | 'paid' | 'restricted';
  access_level: 'public' | 'free_registered' | 'paid' | 'restricted';
} {
  if (accessMode === 'free') {
    return {
      access_mode: 'free',
      access_level: accessLevel === 'public' ? 'public' : 'free_registered',
    };
  }
  if (accessMode === 'restricted' || accessLevel === 'restricted') {
    return { access_mode: 'restricted', access_level: 'restricted' };
  }
  if (accessLevel === 'public' || accessLevel === 'free_registered') {
    return { access_mode: 'free', access_level: accessLevel };
  }
  return { access_mode: 'paid', access_level: 'paid' };
}

class PedagogicalStore {
  private getSupabaseFn: (() => any) | null = null;
  private isInitialized = false;
  private hasExperiencesTable: boolean | null = null;
  private seedExperiences: any[] = [];
  private seedContents: any[] = [];

  private getSeedOfferPricing(experienceId: number): { price: number; compare_at_price?: number } | null {
    const linkedProducts = SEED_PRODUCTS.filter(
      p => (p.status === 'active' || p.is_active) && p.experience_ids?.includes(Number(experienceId))
    );
    for (const prod of linkedProducts) {
      const prodOffers = SEED_OFFERS.filter(o => Number(o.product_id) === Number(prod.id) && isOfferCurrentlyValid(o));
      const chosen = prodOffers.find(o => o.is_default) || prodOffers[0];
      if (chosen) {
        const { effectivePrice, originalPrice } = computeOfferEffectivePrice(chosen);
        return {
          price: effectivePrice,
          compare_at_price: originalPrice > effectivePrice ? originalPrice : undefined,
        };
      }
      if (Number(prod.price || 0) > 0) {
        return {
          price: Number(prod.price),
          compare_at_price: prod.compare_at_price,
        };
      }
    }
    return null;
  }

  private mapSeedExperience(e: any): StoredExperience {
    const modules = Array.isArray(e.modules) ? e.modules : [];
    const totalContents = modules.reduce((sum: number, m: any) => sum + (Array.isArray(m.lessons) ? m.lessons.length : 0), 0);
    const { access_mode, access_level } = resolveAccessModeAndLevel(e.access_mode, e.access_level);
    const offerPricing = access_mode === 'paid' ? this.getSeedOfferPricing(Number(e.id)) : null;

    return {
      id: e.id,
      slug: e.slug || `${String(e.title || 'experiencia').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${e.id}`,
      title: e.title,
      description: e.description || '',
      pedagogical_objectives: e.pedagogical_objectives || '',
      type: e.type || 'journey',
      thumbnail_url: e.thumbnail_url || '/poli_writing.png',
      cover_url: e.thumbnail_url || '/poli_writing.png',
      access_mode,
      access_level,
      status: e.status || 'published',
      price: access_mode === 'free' ? 0 : (offerPricing?.price ?? Number(e.price || 0)),
      compare_at_price: access_mode === 'free' ? undefined : (offerPricing?.compare_at_price ?? e.compare_at_price),
      instructor_name: e.instructor_name || 'Poli Felicidade',
      duration: e.duration || '4 Semanas',
      metadata: e.metadata || {},
      created_at: e.created_at || new Date().toISOString(),
      updated_at: e.updated_at || new Date().toISOString(),
      modules_count: modules.length,
      contents_count: totalContents,
      modules,
    };
  }

  private getBootstrapContents(options?: { type?: string; search?: string }): StoredContent[] {
    let list: StoredContent[] = (this.seedContents || []).map((c: any) => ({
      id: c.id,
      title: c.title,
      description: c.description || '',
      content_type: c.content_type || 'video',
      media_url: c.media_url || c.video_url || '',
      video_url: c.video_url || c.media_url || '',
      media_duration_seconds: Number(c.media_duration_seconds || 0),
      attachment_url: c.attachment_url || '',
      text_body: c.text_body || c.content || '',
      is_free_preview: Boolean(c.is_free_preview),
      status: c.status || 'published',
      metadata: c.metadata || {},
      created_at: c.created_at || new Date().toISOString(),
      updated_at: c.updated_at || new Date().toISOString(),
      used_in: Array.isArray(c.used_in) ? c.used_in : [],
      usage_count: Array.isArray(c.used_in) ? c.used_in.length : 0,
    }));

    if (options?.type && options.type !== 'all') {
      list = list.filter(c => c.content_type === options.type);
    }
    if (options?.search) {
      const term = options.search.toLowerCase();
      list = list.filter(c => c.title.toLowerCase().includes(term));
    }
    return list;
  }

  private handleSupabaseError(context: string, error: any): never {
    if (error?.code === 'SUPABASE_UNREACHABLE' || isSupabaseNetworkError(error)) {
      markSupabaseUnreachable(error?.details || error?.message || 'fetch failed');
      throw new DatabaseUnavailableError();
    }
    console.error(`[PedagogicalStore] ${context}:`, error?.message || error);
    throw new Error(`${context}: ${error?.message || 'Erro de banco de dados'}`);
  }

  private isMissingExperiencesTableError(error: any): boolean {
    if (!error) return false;
    const code = String(error.code || '').toUpperCase();
    const text = [error.message, error.details, error.hint].filter(Boolean).join(' ');
    return (
      code === '42P01' ||
      code === 'PGRST205' ||
      /does not exist|relation .*experiences|could not find the table/i.test(text)
    );
  }

  public resetSchemaCacheForTests() {
    this.hasExperiencesTable = null;
  }

  public getSchemaSource(): 'experiences' | 'courses' | 'seed_fallback' | 'unknown' {
    if (!this.getSupabaseFn?.()) return 'seed_fallback';
    if (this.hasExperiencesTable === true) return 'experiences';
    if (this.hasExperiencesTable === false) return 'courses';
    return 'unknown';
  }

  public async initialize(getSupabaseFn: () => any, seedExperiences?: any[], seedContents?: any[]) {
    this.getSupabaseFn = getSupabaseFn;
    if (Array.isArray(seedExperiences)) this.seedExperiences = seedExperiences;
    if (Array.isArray(seedContents)) this.seedContents = seedContents;
    const sb = this.getSupabaseFn?.();

    if (sb) {
      try {
        console.log('[PedagogicalStore] Verificando tabelas no Supabase PostgreSQL...');
        const { data, error: expErr } = await sb.from('experiences').select('id').limit(1);
        if (expErr && (expErr.code === 'SUPABASE_UNREACHABLE' || isSupabaseNetworkError(expErr))) {
          markSupabaseUnreachable(expErr.details || expErr.message);
          this.hasExperiencesTable = null;
        } else if (expErr && this.isMissingExperiencesTableError(expErr)) {
          this.hasExperiencesTable = false;
          console.log('[PedagogicalStore] Schema detectado: PostgreSQL utilizando tabela "courses" (e módulos/aulas).');
        } else if (expErr) {
          console.warn('[PedagogicalStore] Erro transitório ao verificar tabela "experiences":', expErr.message || expErr);
          this.hasExperiencesTable = null;
        } else if (data !== null) {
          this.hasExperiencesTable = true;
          console.log('[PedagogicalStore] Schema detectado: PostgreSQL utilizando tabela "experiences".');
        } else {
          this.hasExperiencesTable = null;
        }
        this.isInitialized = true;
        return;
      } catch (err: any) {
        if (isSupabaseNetworkError(err)) {
          markSupabaseUnreachable(err?.message);
        } else {
          console.error('[PedagogicalStore] Erro ao verificar schema no Supabase:', err?.message || err);
        }
        this.hasExperiencesTable = null;
      }
    }

    this.isInitialized = true;
  }

  private async checkExperiencesTable(sb: any): Promise<boolean> {
    if (this.hasExperiencesTable !== null) return this.hasExperiencesTable;
    try {
      const { data, error } = await sb.from('experiences').select('id').limit(1);
      if (error && (error.code === 'SUPABASE_UNREACHABLE' || isSupabaseNetworkError(error))) {
        markSupabaseUnreachable(error.details || error.message);
        throw new DatabaseUnavailableError();
      }
      if (error && this.isMissingExperiencesTableError(error)) {
        this.hasExperiencesTable = false;
        return false;
      }
      if (error) {
        this.handleSupabaseError('Erro ao verificar tabela experiences no Supabase', error);
      }
      if (data !== null) {
        this.hasExperiencesTable = true;
        return true;
      }
      this.hasExperiencesTable = false;
      return false;
    } catch (err: any) {
      if (err instanceof DatabaseUnavailableError) throw err;
      if (isSupabaseNetworkError(err)) {
        markSupabaseUnreachable(err?.message);
        throw new DatabaseUnavailableError();
      }
      throw err;
    }
  }

  // ============================================================================
  // EXPERIENCES (SELECT, INSERT, UPDATE, STATUS, DELETE)
  // ============================================================================

  private async getOfferPriceMap(sb: any, experienceIds: number[]): Promise<Map<number, { price: number; compare_at_price?: number }>> {
    const priceMap = new Map<number, { price: number; compare_at_price?: number }>();
    if (!sb || experienceIds.length === 0) return priceMap;

    try {
      const { data: links } = await sb
        .from('product_experiences')
        .select('product_id, experience_id')
        .in('experience_id', experienceIds);

      if (!links || links.length === 0) return priceMap;

      const productIds = Array.from(new Set(links.map((l: any) => Number(l.product_id)).filter(Boolean)));
      if (productIds.length === 0) return priceMap;

      const { data: activeProducts } = await sb
        .from('products')
        .select('id, status, is_active')
        .in('id', productIds);

      const activeProductIds = new Set(
        (activeProducts || [])
          .filter((p: any) => p.status === 'active' || p.is_active === true)
          .map((p: any) => Number(p.id))
      );

      if (activeProductIds.size === 0) return priceMap;

      const { data: offers } = await sb
        .from('offers')
        .select('id, product_id, price, promotional_price, is_default, status, is_indefinite, starts_at, ends_at')
        .in('product_id', Array.from(activeProductIds))
        .eq('status', 'active');

      const validOffers = (offers || []).filter((o: any) => isOfferCurrentlyValid(o));
      if (validOffers.length === 0) return priceMap;

      const bestOfferByProduct = new Map<number, { price: number; compare_at_price?: number; is_default: boolean }>();
      for (const offer of validOffers) {
        const pid = Number(offer.product_id);
        const rawPrice = Number(offer.price || 0);
        const promo = offer.promotional_price !== null && offer.promotional_price !== undefined
          ? Number(offer.promotional_price)
          : null;
        const effectivePrice = promo !== null && promo >= 0 && promo < rawPrice ? promo : rawPrice;
        const compareAt = promo !== null && promo >= 0 && promo < rawPrice ? rawPrice : undefined;
        const isDef = Boolean(offer.is_default);

        const prev = bestOfferByProduct.get(pid);
        if (!prev || (isDef && !prev.is_default)) {
          bestOfferByProduct.set(pid, { price: effectivePrice, compare_at_price: compareAt, is_default: isDef });
        }
      }

      for (const link of links) {
        const expId = Number(link.experience_id);
        const pid = Number(link.product_id);
        const offerInfo = bestOfferByProduct.get(pid);
        if (offerInfo && !priceMap.has(expId)) {
          priceMap.set(expId, { price: offerInfo.price, compare_at_price: offerInfo.compare_at_price });
        }
      }
    } catch {
      // Tabela offers/product_experiences pode não existir antes da migration 005
    }
    return priceMap;
  }

  public async getAllExperiences(options?: { 
    includeUnpublished?: boolean; 
    type?: string; 
    access_level?: string; 
    search?: string; 
  }): Promise<StoredExperience[]> {
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      let list = this.seedExperiences.map(e => this.mapSeedExperience(e));
      if (!options?.includeUnpublished) {
        list = list.filter(e => e.status === 'published');
      }
      if (options?.type) {
        list = list.filter(e => e.type === options.type);
      }
      if (options?.access_level) {
        list = list.filter(e => e.access_level === options.access_level);
      }
      if (options?.search) {
        const term = options.search.toLowerCase();
        list = list.filter(e => e.title.toLowerCase().includes(term));
      }
      return list;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      let query = sb.from('experiences').select('*');
      if (!options?.includeUnpublished) {
        query = query.eq('status', 'published');
      }
      if (options?.type) {
        query = query.eq('type', options.type);
      }
      if (options?.access_level) {
        query = query.eq('access_level', options.access_level);
      }
      if (options?.search) {
        query = query.ilike('title', `%${options.search}%`);
      }
      query = query.order('id', { ascending: true });

      const { data: exps, error } = await query;
      if (error) {
        this.handleSupabaseError('Erro ao buscar experiências do Supabase', error);
      }

      const expRows = exps || [];
      let allModules: any[] = [];
      let allLinks: any[] = [];
      try {
        const [{ data: mods }, { data: links }] = await Promise.all([
          sb.from('modules').select('*').order('order_index', { ascending: true }),
          sb.from('module_contents').select('*'),
        ]);
        allModules = mods || [];
        allLinks = links || [];
      } catch {
        allModules = [];
        allLinks = [];
      }
      const offerPrices = await this.getOfferPriceMap(sb, expRows.map((e: any) => Number(e.id)));

      return expRows.map((exp: any) => {
        const expModules = (allModules || []).filter((m: any) => Number(m.experience_id || m.course_id) === Number(exp.id));
        const moduleIds = expModules.map((m: any) => m.id);
        const totalContents = (allLinks || []).filter((l: any) => moduleIds.includes(l.module_id)).length;
        const pricing = offerPrices.get(Number(exp.id));
        const resolvedMode = exp.access_mode || resolveAccessModeAndLevel(undefined, exp.access_level).access_mode;

        return {
          ...exp,
          access_mode: resolvedMode,
          price: resolvedMode === 'free' || resolvedMode === 'restricted' ? 0 : (pricing?.price ?? 0),
          compare_at_price: resolvedMode === 'paid' ? pricing?.compare_at_price : undefined,
          modules_count: expModules.length,
          contents_count: totalContents,
          modules: expModules,
        };
      });
    }

    // Mapeamento nativo na tabela 'courses' do Supabase
    let query = sb.from('courses').select('*, users!teacher_id(name)');
    if (options?.search) {
      query = query.ilike('title', `%${options.search}%`);
    }
    query = query.order('id', { ascending: true });

    const { data: courses, error } = await query;
    if (error) {
      this.handleSupabaseError('Erro ao buscar courses no Supabase', error);
    }

    const { data: allModules } = await sb.from('modules').select('*').order('order_index', { ascending: true });
    const { data: allLessons } = await sb.from('lessons').select('*');

    const mapped: StoredExperience[] = (courses || []).map((c: any) => {
      const { description, meta } = decodeDescriptionMeta(c.description);
      const expModules = (allModules || []).filter((m: any) => Number(m.course_id) === Number(c.id));
      const moduleIds = expModules.map((m: any) => m.id);
      const expLessons = (allLessons || []).filter((l: any) => moduleIds.includes(l.module_id));

      const type = meta.type || inferTypeFromTitle(c.title);
      const status = meta.status || 'published';
      const access_level = meta.access_level || (c.price > 0 ? 'paid' : 'free_registered');
      const slug = meta.slug || c.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + `-${c.id}`;

      return {
        id: c.id,
        slug,
        title: c.title,
        description,
        type,
        thumbnail_url: c.thumbnail || '/poli_writing.png',
        access_level,
        status,
        price: Number(c.price || 0),
        compare_at_price: meta.compare_at_price,
        instructor_name: c.users?.name || meta.instructor_name || 'Poli Felicidade',
        duration: meta.duration || '4 Semanas',
        metadata: meta,
        created_at: c.created_at,
        updated_at: c.created_at,
        modules_count: expModules.length,
        contents_count: expLessons.length,
        modules: expModules,
      };
    });

    let filtered = mapped;
    if (!options?.includeUnpublished) {
      filtered = filtered.filter(e => e.status === 'published');
    }
    if (options?.type) {
      filtered = filtered.filter(e => e.type === options.type);
    }
    if (options?.access_level) {
      filtered = filtered.filter(e => e.access_level === options.access_level);
    }

    return filtered;
  }

  public async getExperienceById(id: number): Promise<StoredExperience | null> {
    const expId = Number(id);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      const found = this.seedExperiences.find(e => Number(e.id) === expId);
      return found ? this.mapSeedExperience(found) : null;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const { data: exp, error } = await sb.from('experiences').select('*').eq('id', expId).single();
      if (error || !exp) return null;

      const { data: modules } = await sb.from('modules').select('*').eq('experience_id', expId).order('order_index', { ascending: true });
      const expModules = modules || [];

      const moduleIds = expModules.map((m: any) => m.id);
      let links: any[] = [];
      if (moduleIds.length > 0) {
        const { data: linkData } = await sb.from('module_contents').select('*').in('module_id', moduleIds).order('order_index', { ascending: true });
        links = linkData || [];
      }

      const contentIds = links.map((l: any) => l.content_id);
      let contents: any[] = [];
      if (contentIds.length > 0) {
        const { data: contentData } = await sb.from('contents').select('*').in('id', contentIds);
        contents = contentData || [];
      }

      const populatedModules = expModules.map((mod: any) => {
        const modLinks = links.filter((l: any) => Number(l.module_id) === Number(mod.id)).sort((a: any, b: any) => a.order_index - b.order_index);
        const lessons = modLinks.map((link: any) => {
          const content = contents.find((c: any) => Number(c.id) === Number(link.content_id));
          if (!content) return null;
          return {
            id: content.id,
            module_id: mod.id,
            title: content.title,
            description: content.description || '',
            content_type: content.content_type,
            media_url: content.media_url || content.video_url || '',
            video_url: content.video_url || content.media_url || '',
            media_duration_seconds: content.media_duration_seconds,
            attachment_url: content.attachment_url || '',
            text_body: content.text_body || '',
            content: content.text_body || '',
            is_free_preview: content.is_free_preview,
            status: content.status || 'published',
            order_index: link.order_index,
            created_at: content.created_at,
            updated_at: content.updated_at,
          };
        }).filter(Boolean);

        return {
          ...mod,
          lessons,
        };
      });

      const totalContents = populatedModules.reduce((sum: number, m: any) => sum + m.lessons.length, 0);
      const offerPrices = await this.getOfferPriceMap(sb, [expId]);
      const pricing = offerPrices.get(expId);
      const resolvedMode = exp.access_mode || resolveAccessModeAndLevel(undefined, exp.access_level).access_mode;

      return {
        ...exp,
        access_mode: resolvedMode,
        price: resolvedMode === 'free' || resolvedMode === 'restricted' ? 0 : (pricing?.price ?? 0),
        compare_at_price: resolvedMode === 'paid' ? pricing?.compare_at_price : undefined,
        modules: populatedModules,
        modules_count: populatedModules.length,
        contents_count: totalContents,
      };
    }

    // Mapeamento nativo na tabela 'courses'
    const { data: course, error } = await sb.from('courses').select('*, users!teacher_id(name)').eq('id', expId).single();
    if (error || !course) return null;

    const { description, meta } = decodeDescriptionMeta(course.description);
    const { data: modules } = await sb.from('modules').select('*').eq('course_id', expId).order('order_index', { ascending: true });
    const expModules = modules || [];

    const moduleIds = expModules.map((m: any) => m.id);
    let lessons: any[] = [];
    if (moduleIds.length > 0) {
      const { data: lessonData } = await sb.from('lessons').select('*').in('module_id', moduleIds).order('order_index', { ascending: true });
      lessons = lessonData || [];
    }

    const populatedModules = expModules.map((mod: any) => {
      const modLessons = lessons.filter((l: any) => Number(l.module_id) === Number(mod.id)).sort((a: any, b: any) => a.order_index - b.order_index);
      return {
        id: mod.id,
        experience_id: expId,
        title: mod.title,
        order_index: mod.order_index,
        created_at: mod.created_at,
        updated_at: mod.created_at,
        lessons: modLessons.map((l: any) => ({
          id: l.id,
          module_id: mod.id,
          title: l.title,
          description: l.content || '',
          content_type: l.video_url ? 'video' : 'practice',
          media_url: l.video_url || '',
          video_url: l.video_url || '',
          media_duration_seconds: 600,
          attachment_url: l.attachment_url || '',
          text_body: l.content || '',
          content: l.content || '',
          is_free_preview: false,
          status: 'published',
          order_index: l.order_index,
          created_at: l.created_at,
          updated_at: l.created_at,
        })),
      };
    });

    const totalContents = populatedModules.reduce((sum: number, m: any) => sum + m.lessons.length, 0);
    const type = meta.type || inferTypeFromTitle(course.title);
    const status = meta.status || 'published';
    const access_level = meta.access_level || (course.price > 0 ? 'paid' : 'free_registered');
    const slug = meta.slug || course.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + `-${course.id}`;

    return {
      id: course.id,
      slug,
      title: course.title,
      description,
      type,
      thumbnail_url: course.thumbnail || '/poli_writing.png',
      access_level,
      status,
      price: Number(course.price || 0),
      compare_at_price: meta.compare_at_price,
      instructor_name: course.users?.name || meta.instructor_name || 'Poli Felicidade',
      duration: meta.duration || '4 Semanas',
      metadata: meta,
      created_at: course.created_at,
      updated_at: course.created_at,
      modules: populatedModules,
      modules_count: populatedModules.length,
      contents_count: totalContents,
    };
  }

  public async createExperience(data: {
    title: string;
    description?: string;
    pedagogical_objectives?: string;
    type?: string;
    thumbnail_url?: string;
    access_mode?: 'free' | 'paid' | 'restricted';
    access_level?: 'public' | 'free_registered' | 'paid' | 'restricted';
    status?: 'draft' | 'published' | 'archived';
    price?: number;
    compare_at_price?: number;
    instructor_name?: string;
    duration?: string;
    slug?: string;
    teacher_id?: number;
  }): Promise<StoredExperience> {
    const sb = this.getSupabaseFn?.();
    const title = (data.title || '').trim();
    if (!title) {
      throw new Error('Informe o título da experiência.');
    }

    if (!sb) {
      if (isSupabaseConfigured()) {
        throw new DatabaseUnavailableError();
      }
      const type = data.type || 'journey';
      const status = data.status || 'draft';
      const { access_mode, access_level } = resolveAccessModeAndLevel(data.access_mode, data.access_level || 'paid');
      const newId = this.seedExperiences.reduce((max, e) => Math.max(max, Number(e.id || 0)), 0) + 1;
      const slug = data.slug || `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${newId}`;
      const nowIso = new Date().toISOString();
      const newExp = {
        id: newId,
        slug,
        title,
        description: (data.description || '').trim(),
        pedagogical_objectives: (data.pedagogical_objectives || '').trim(),
        type,
        thumbnail_url: data.thumbnail_url || '/poli_writing.png',
        access_mode,
        access_level,
        status,
        instructor_name: data.instructor_name || 'Poli Felicidade',
        duration: data.duration || '4 Semanas',
        metadata: {},
        created_at: nowIso,
        updated_at: nowIso,
        modules: [],
      };
      this.seedExperiences.push(newExp);
      return this.mapSeedExperience(newExp);
    }

    const type = data.type || 'journey';
    const status = data.status || 'draft';
    const { access_mode, access_level } = resolveAccessModeAndLevel(data.access_mode, data.access_level || 'paid');
    const cleanDesc = (data.description || '').trim();
    const cleanObjectives = (data.pedagogical_objectives || '').trim();
    const thumbnail = data.thumbnail_url || '/poli_writing.png';
    const price = data.price !== undefined ? Number(data.price) : 0;
    const compare_at_price = data.compare_at_price !== undefined ? Number(data.compare_at_price) : undefined;
    const instructor_name = data.instructor_name || 'Poli Felicidade';
    const duration = data.duration || '4 Semanas';

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const slug = data.slug || `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${Date.now()}`;
      const record = {
        title,
        slug,
        description: cleanDesc,
        pedagogical_objectives: cleanObjectives || null,
        type,
        thumbnail_url: thumbnail,
        access_mode,
        access_level,
        status,
        instructor_name,
        duration,
        metadata: {},
      };

      const { data: inserted, error } = await sb.from('experiences').insert(record).select().single();
      if (error) {
        this.handleSupabaseError('Erro ao inserir na tabela experiences', error);
      }

      return {
        ...inserted,
        cover_url: inserted.thumbnail_url || thumbnail,
        price: access_mode === 'free' ? 0 : price,
        modules_count: 0,
        contents_count: 0,
        modules: [],
      };
    }

    // Inserção em 'courses' no Supabase
    const metaPayload = {
      type,
      status,
      access_level,
      compare_at_price,
      instructor_name,
      duration,
      slug: data.slug,
    };
    const encodedDescription = encodeDescriptionMeta(cleanDesc, metaPayload);

    const courseInsert = {
      title,
      description: encodedDescription,
      thumbnail,
      price,
      teacher_id: data.teacher_id || 1,
    };

    console.log('[PedagogicalStore] Inserindo na tabela courses do Supabase:', { title, price, thumbnail });
    const { data: inserted, error } = await sb.from('courses').insert(courseInsert).select().single();

    if (error) {
      this.handleSupabaseError('Erro ao inserir em courses no Supabase', error);
    }

    console.log('[PedagogicalStore] Experiência criada com sucesso no Supabase! ID gerado:', inserted.id);

    return {
      id: inserted.id,
      slug: data.slug || `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${inserted.id}`,
      title: inserted.title,
      description: cleanDesc,
      type,
      thumbnail_url: inserted.thumbnail,
      cover_url: inserted.thumbnail,
      access_level,
      status,
      price: Number(inserted.price || 0),
      compare_at_price,
      instructor_name,
      duration,
      metadata: metaPayload,
      created_at: inserted.created_at,
      updated_at: inserted.created_at,
      modules_count: 0,
      contents_count: 0,
      modules: [],
    };
  }

  public async updateExperience(id: number, data: Partial<StoredExperience>): Promise<StoredExperience | null> {
    const expId = Number(id);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      const found = this.seedExperiences.find(e => Number(e.id) === expId);
      if (!found) return null;
      if (data.title !== undefined) found.title = String(data.title).trim();
      if (data.slug !== undefined) found.slug = String(data.slug).trim();
      if (data.description !== undefined) found.description = data.description;
      if (data.pedagogical_objectives !== undefined) found.pedagogical_objectives = data.pedagogical_objectives;
      if (data.type !== undefined) found.type = data.type;
      if (data.thumbnail_url !== undefined || data.cover_url !== undefined) {
        found.thumbnail_url = data.thumbnail_url || data.cover_url;
      }
      if (data.access_mode !== undefined || data.access_level !== undefined) {
        const resolved = resolveAccessModeAndLevel(data.access_mode, data.access_level);
        found.access_mode = resolved.access_mode;
        found.access_level = resolved.access_level;
      }
      if (data.status !== undefined) found.status = data.status;
      if (data.instructor_name !== undefined) found.instructor_name = data.instructor_name;
      if (data.duration !== undefined) found.duration = data.duration;
      found.updated_at = new Date().toISOString();
      return this.mapSeedExperience(found);
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const updatePayload: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };
      if (data.title !== undefined) updatePayload.title = String(data.title).trim();
      if (data.slug !== undefined) updatePayload.slug = String(data.slug).trim();
      if (data.description !== undefined) updatePayload.description = data.description;
      if (data.pedagogical_objectives !== undefined) updatePayload.pedagogical_objectives = data.pedagogical_objectives;
      if (data.type !== undefined) updatePayload.type = data.type;
      if (data.thumbnail_url !== undefined || data.cover_url !== undefined) {
        updatePayload.thumbnail_url = data.thumbnail_url || data.cover_url;
      }
      if (data.access_mode !== undefined || data.access_level !== undefined) {
        const resolved = resolveAccessModeAndLevel(data.access_mode, data.access_level);
        updatePayload.access_mode = resolved.access_mode;
        updatePayload.access_level = resolved.access_level;
      }
      if (data.status !== undefined) updatePayload.status = data.status;
      if (data.instructor_name !== undefined) updatePayload.instructor_name = data.instructor_name;
      if (data.duration !== undefined) updatePayload.duration = data.duration;
      if (data.metadata !== undefined) updatePayload.metadata = data.metadata;

      const { data: updated, error } = await sb.from('experiences').update(updatePayload).eq('id', expId).select().single();

      if (error) {
        this.handleSupabaseError('Erro ao atualizar experiência no Supabase', error);
      }
      return this.getExperienceById(expId) || updated;
    }

    // Atualização em courses
    const { data: currentCourse } = await sb.from('courses').select('*').eq('id', expId).single();
    if (!currentCourse) return null;

    const { description: currDesc, meta: currMeta } = decodeDescriptionMeta(currentCourse.description);
    const newDesc = data.description !== undefined ? data.description : currDesc;
    const newMeta = {
      ...currMeta,
      ...(data.type ? { type: data.type } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.access_level ? { access_level: data.access_level } : {}),
      ...(data.compare_at_price !== undefined ? { compare_at_price: data.compare_at_price } : {}),
      ...(data.duration ? { duration: data.duration } : {}),
    };

    const updatePayload: any = {
      description: encodeDescriptionMeta(newDesc, newMeta),
    };
    if (data.title) updatePayload.title = data.title;
    if (data.thumbnail_url) updatePayload.thumbnail = data.thumbnail_url;
    if (data.price !== undefined) updatePayload.price = Number(data.price);

    const { data: updated, error } = await sb.from('courses').update(updatePayload).eq('id', expId).select().single();
    if (error) {
      this.handleSupabaseError('Erro ao atualizar course no Supabase', error);
    }

    return this.getExperienceById(expId);
  }

  public async setExperienceStatus(id: number, status: 'draft' | 'published' | 'archived'): Promise<boolean> {
    const expId = Number(id);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      const found = this.seedExperiences.find(e => Number(e.id) === expId);
      if (!found) return false;
      found.status = status;
      found.updated_at = new Date().toISOString();
      return true;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const { error } = await sb.from('experiences').update({ status, updated_at: new Date().toISOString() }).eq('id', expId);
      return !error;
    }

    const { data: currentCourse } = await sb.from('courses').select('description').eq('id', expId).single();
    if (!currentCourse) return false;

    const { description, meta } = decodeDescriptionMeta(currentCourse.description);
    meta.status = status;
    const encoded = encodeDescriptionMeta(description, meta);

    const { error } = await sb.from('courses').update({ description: encoded }).eq('id', expId);
    return !error;
  }

  public async deleteExperience(id: number): Promise<boolean> {
    return this.setExperienceStatus(id, 'archived');
  }

  // ============================================================================
  // MODULES (CRUD & REORDERING)
  // ============================================================================

  public async createModule(data: { experience_id: number; title?: string; description?: string; status?: 'draft' | 'published' | 'archived'; drip_days?: number }): Promise<StoredModule | null> {
    const expId = Number(data.experience_id);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      const found = this.seedExperiences.find(e => Number(e.id) === expId);
      if (!found) return null;
      if (!Array.isArray(found.modules)) found.modules = [];
      const orderIndex = found.modules.length + 1;
      const nowIso = new Date().toISOString();
      const newMod: StoredModule = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        experience_id: expId,
        title: data.title || `Módulo 0${orderIndex}`,
        description: data.description || '',
        status: data.status || 'published',
        drip_days: data.drip_days !== undefined ? Number(data.drip_days) : 0,
        order_index: orderIndex,
        created_at: nowIso,
        updated_at: nowIso,
        lessons: [],
      };
      found.modules.push(newMod);
      return newMod;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const { data: existingModules } = await sb.from('modules').select('id').eq('experience_id', expId);
      const orderIndex = (existingModules?.length || 0) + 1;

      const record = {
        experience_id: expId,
        title: data.title || `Módulo 0${orderIndex}`,
        description: data.description || '',
        status: data.status || 'published',
        drip_days: data.drip_days !== undefined ? Number(data.drip_days) : 0,
        order_index: orderIndex,
      };

      const { data: inserted, error } = await sb.from('modules').insert(record).select().single();
      if (error) {
        this.handleSupabaseError('Erro ao criar módulo no Supabase', error);
      }
      return inserted;
    }

    // Inserção com course_id
    const { data: existingModules } = await sb.from('modules').select('id').eq('course_id', expId);
    const orderIndex = (existingModules?.length || 0) + 1;

    const { data: inserted, error } = await sb.from('modules').insert({
      course_id: expId,
      title: data.title || `Módulo 0${orderIndex}`,
      order_index: orderIndex,
    }).select().single();

    if (error) {
      this.handleSupabaseError('Erro ao criar módulo em modules', error);
    }

    return {
      id: inserted.id,
      experience_id: expId,
      title: inserted.title,
      description: data.description || '',
      status: 'published',
      drip_days: 0,
      order_index: inserted.order_index,
      created_at: inserted.created_at,
      updated_at: inserted.created_at,
      lessons: [],
    };
  }

  public async updateModule(id: number, data: Partial<StoredModule>): Promise<StoredModule | null> {
    const modId = Number(id);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      for (const exp of this.seedExperiences) {
        const mod = (exp.modules || []).find((m: any) => Number(m.id) === modId);
        if (mod) {
          if (data.title !== undefined) mod.title = data.title;
          if (data.description !== undefined) mod.description = data.description;
          if (data.status !== undefined) mod.status = data.status;
          if (data.drip_days !== undefined) mod.drip_days = Number(data.drip_days);
          if (data.order_index !== undefined) mod.order_index = Number(data.order_index);
          mod.updated_at = new Date().toISOString();
          return mod;
        }
      }
      return null;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const payload: Record<string, any> = { updated_at: new Date().toISOString() };
      if (data.title !== undefined) payload.title = data.title;
      if (data.description !== undefined) payload.description = data.description;
      if (data.status !== undefined) payload.status = data.status;
      if (data.drip_days !== undefined) payload.drip_days = Number(data.drip_days);
      if (data.order_index !== undefined) payload.order_index = Number(data.order_index);

      const { data: updated, error } = await sb.from('modules').update(payload).eq('id', modId).select().single();
      if (error) {
        this.handleSupabaseError('Erro ao atualizar módulo', error);
      }
      return updated;
    }

    const payload: any = {};
    if (data.title) payload.title = data.title;
    if (data.order_index !== undefined) payload.order_index = data.order_index;

    const { data: updated, error } = await sb.from('modules').update(payload).eq('id', modId).select().single();
    if (error) {
      this.handleSupabaseError('Erro ao atualizar módulo em modules', error);
    }

    return {
      id: updated.id,
      experience_id: updated.course_id,
      title: updated.title,
      status: 'published',
      drip_days: 0,
      order_index: updated.order_index,
      created_at: updated.created_at,
      updated_at: updated.created_at,
    };
  }

  public async deleteModule(id: number): Promise<boolean> {
    const modId = Number(id);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      for (const exp of this.seedExperiences) {
        const idx = (exp.modules || []).findIndex((m: any) => Number(m.id) === modId);
        if (idx !== -1) {
          exp.modules.splice(idx, 1);
          return true;
        }
      }
      return false;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      await sb.from('module_contents').delete().eq('module_id', modId);
      const { error } = await sb.from('modules').delete().eq('id', modId);
      return !error;
    }

    await sb.from('lessons').delete().eq('module_id', modId);
    const { error } = await sb.from('modules').delete().eq('id', modId);
    return !error;
  }

  public async reorderModules(experienceId: number, moduleIds: number[]): Promise<any[]> {
    const expId = Number(experienceId);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      const exp = this.seedExperiences.find(e => Number(e.id) === expId);
      if (!exp || !Array.isArray(exp.modules)) return [];
      moduleIds.forEach((id, i) => {
        const m = exp.modules.find((mod: any) => Number(mod.id) === Number(id));
        if (m) m.order_index = i + 1;
      });
      exp.modules.sort((a: any, b: any) => a.order_index - b.order_index);
      return exp.modules;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    for (let i = 0; i < moduleIds.length; i++) {
      await sb.from('modules').update({ order_index: i + 1 }).eq('id', Number(moduleIds[i]));
    }

    if (useExpTable) {
      const { data: updated } = await sb.from('modules').select('*').eq('experience_id', expId).order('order_index', { ascending: true });
      return updated || [];
    }

    const { data: updated } = await sb.from('modules').select('*').eq('course_id', expId).order('order_index', { ascending: true });
    return updated || [];
  }

  // ============================================================================
  // CONTENTS (GLOBAL ATOMIC REPOSITORY & LESSONS)
  // ============================================================================

  public async getAllContents(options?: { type?: string; search?: string }): Promise<StoredContent[]> {
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      return this.getBootstrapContents(options);
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      let query = sb.from('contents').select('*');
      if (options?.type && options.type !== 'all') {
        query = query.eq('content_type', options.type);
      }
      if (options?.search) {
        query = query.ilike('title', `%${options.search}%`);
      }
      query = query.order('id', { ascending: false });

      const { data: contents, error } = await query;
      if (error) {
        this.handleSupabaseError('Erro ao buscar conteúdos do Supabase', error);
      }

      const { data: links } = await sb.from('module_contents').select('*');
      const { data: modules } = await sb.from('modules').select('*');
      const { data: experiences } = await sb.from('experiences').select('*');

      return (contents || []).map((content: any) => {
        const itemLinks = (links || []).filter((l: any) => Number(l.content_id) === Number(content.id));
        const usedIn: any[] = [];

        for (const link of itemLinks) {
          const mod = (modules || []).find((m: any) => Number(m.id) === Number(link.module_id));
          if (mod) {
            const exp = (experiences || []).find((e: any) => Number(e.id) === Number(mod.experience_id));
            if (exp) {
              usedIn.push({
                experience_id: exp.id,
                experience_title: exp.title,
                module_id: mod.id,
                module_title: mod.title,
              });
            }
          }
        }

        return {
          ...content,
          used_in: usedIn,
          usage_count: usedIn.length,
        };
      });
    }

    // Leitura das aulas da tabela 'lessons' do Supabase
    let query = sb.from('lessons').select('*');
    if (options?.search) {
      query = query.ilike('title', `%${options.search}%`);
    }
    query = query.order('id', { ascending: false });

    const { data: lessons, error } = await query;
    if (error) {
      this.handleSupabaseError('Erro ao buscar lessons no Supabase', error);
    }

    const { data: modules } = await sb.from('modules').select('*');
    const { data: courses } = await sb.from('courses').select('id, title');

    return (lessons || []).map((l: any) => {
      const mod = (modules || []).find((m: any) => m.id === l.module_id);
      const course = mod ? (courses || []).find((c: any) => c.id === mod.course_id) : null;
      const usedIn = course && mod ? [{
        experience_id: course.id,
        experience_title: course.title,
        module_id: mod.id,
        module_title: mod.title,
      }] : [];

      return {
        id: l.id,
        title: l.title,
        description: l.content || '',
        content_type: l.video_url ? 'video' : 'practice',
        media_url: l.video_url || '',
        video_url: l.video_url || '',
        media_duration_seconds: 600,
        attachment_url: l.attachment_url || '',
        text_body: l.content || '',
        is_free_preview: false,
        status: 'published',
        metadata: {},
        created_at: l.created_at,
        updated_at: l.created_at,
        used_in: usedIn,
        usage_count: usedIn.length,
      };
    });
  }

  public async getContentById(id: number): Promise<StoredContent | null> {
    const contentId = Number(id);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      const list = this.getBootstrapContents();
      return list.find(c => Number(c.id) === contentId) || null;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const { data: content, error } = await sb.from('contents').select('*').eq('id', contentId).single();
      if (error || !content) return null;

      const { data: links } = await sb.from('module_contents').select('*').eq('content_id', contentId);
      const usedIn: any[] = [];

      for (const link of (links || [])) {
        const { data: mod } = await sb.from('modules').select('*').eq('id', link.module_id).single();
        if (mod) {
          const { data: exp } = await sb.from('experiences').select('*').eq('id', mod.experience_id).single();
          if (exp) {
            usedIn.push({
              experience_id: exp.id,
              experience_title: exp.title,
              module_id: mod.id,
              module_title: mod.title,
            });
          }
        }
      }

      return {
        ...content,
        used_in: usedIn,
        usage_count: usedIn.length,
      };
    }

    const { data: l, error } = await sb.from('lessons').select('*').eq('id', contentId).single();
    if (error || !l) return null;

    const { data: mod } = await sb.from('modules').select('*').eq('id', l.module_id).single();
    const { data: course } = mod ? await sb.from('courses').select('id, title').eq('id', mod.course_id).single() : { data: null };

    const usedIn = course && mod ? [{
      experience_id: course.id,
      experience_title: course.title,
      module_id: mod.id,
      module_title: mod.title,
    }] : [];

    return {
      id: l.id,
      title: l.title,
      description: l.content || '',
      content_type: l.video_url ? 'video' : 'practice',
      media_url: l.video_url || '',
      video_url: l.video_url || '',
      media_duration_seconds: 600,
      attachment_url: l.attachment_url || '',
      text_body: l.content || '',
      is_free_preview: false,
      status: 'published',
      metadata: {},
      created_at: l.created_at,
      updated_at: l.created_at,
      used_in: usedIn,
      usage_count: usedIn.length,
    };
  }

  public async createContent(data: Partial<StoredContent>, targetModuleId?: number): Promise<{ content: any; lesson: any }> {
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      const nowIso = new Date().toISOString();
      const newId = Date.now() + Math.floor(Math.random() * 1000);
      const mediaUrl = data.media_url || data.video_url || '';
      const bodyText = data.text_body || (data as any).content || data.description || '';
      const newContent: any = {
        id: newId,
        title: data.title || 'Novo Conteúdo',
        description: data.description || '',
        content_type: data.content_type || 'video',
        media_url: mediaUrl,
        video_url: mediaUrl,
        media_duration_seconds: data.media_duration_seconds ? Number(data.media_duration_seconds) : 0,
        attachment_url: data.attachment_url || '',
        text_body: bodyText,
        content: bodyText,
        is_free_preview: Boolean(data.is_free_preview),
        status: data.status || 'published',
        metadata: data.metadata || {},
        used_in: [],
        created_at: nowIso,
        updated_at: nowIso,
      };
      this.seedContents.unshift(newContent);

      let lessonResult: any = newContent;
      if (targetModuleId) {
        const modId = Number(targetModuleId);
        for (const exp of this.seedExperiences) {
          const mod = (exp.modules || []).find((m: any) => Number(m.id) === modId);
          if (mod) {
            if (!Array.isArray(mod.lessons)) mod.lessons = [];
            const orderIndex = mod.lessons.length + 1;
            lessonResult = {
              ...newContent,
              module_id: modId,
              order_index: orderIndex,
            };
            mod.lessons.push(lessonResult);
            newContent.used_in.push({
              experience_id: exp.id,
              experience_title: exp.title,
              module_id: mod.id,
              module_title: mod.title,
            });
            break;
          }
        }
      }
      return { content: newContent, lesson: lessonResult };
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const mediaUrl = data.media_url || data.video_url || '';
      const bodyText = data.text_body || (data as any).content || data.description || '';

      const newContent = {
        title: data.title || 'Novo Conteúdo',
        description: data.description || '',
        content_type: data.content_type || 'video',
        media_url: mediaUrl,
        video_url: mediaUrl,
        media_duration_seconds: data.media_duration_seconds ? Number(data.media_duration_seconds) : 0,
        attachment_url: data.attachment_url || '',
        text_body: bodyText,
        is_free_preview: Boolean(data.is_free_preview),
        status: data.status || 'published',
        metadata: data.metadata || {},
      };

      const { data: inserted, error } = await sb.from('contents').insert(newContent).select().single();
      if (error) {
        this.handleSupabaseError('Erro ao criar conteúdo', error);
      }

      let lessonResult: any = inserted;

      if (targetModuleId) {
        const modId = Number(targetModuleId);
        const { data: existingLinks } = await sb.from('module_contents').select('id').eq('module_id', modId);
        const orderIndex = (existingLinks?.length || 0) + 1;

        await sb.from('module_contents').insert({
          module_id: modId,
          content_id: inserted.id,
          order_index: orderIndex,
        });

        lessonResult = {
          ...inserted,
          module_id: modId,
          content: bodyText,
          order_index: orderIndex,
        };
      }

      return { content: inserted, lesson: lessonResult };
    }

    // Inserção como aula na tabela 'lessons'
    const modId = Number(targetModuleId || 1);
    const { data: existingLessons } = await sb.from('lessons').select('id').eq('module_id', modId);
    const orderIndex = (existingLessons?.length || 0) + 1;

    const lessonInsert = {
      module_id: modId,
      title: data.title || 'Novo Conteúdo',
      content: data.text_body || (data as any).content || data.description || '',
      video_url: data.video_url || data.media_url || '',
      attachment_url: data.attachment_url || '',
      order_index: orderIndex,
    };

    const { data: insertedLesson, error } = await sb.from('lessons').insert(lessonInsert).select().single();
    if (error) {
      this.handleSupabaseError('Erro ao criar lesson', error);
    }

    const formatted = {
      id: insertedLesson.id,
      module_id: modId,
      title: insertedLesson.title,
      description: insertedLesson.content,
      content: insertedLesson.content,
      text_body: insertedLesson.content,
      content_type: insertedLesson.video_url ? 'video' : 'practice',
      media_url: insertedLesson.video_url,
      video_url: insertedLesson.video_url,
      media_duration_seconds: 600,
      attachment_url: insertedLesson.attachment_url,
      is_free_preview: false,
      status: 'published',
      order_index: insertedLesson.order_index,
      created_at: insertedLesson.created_at,
      updated_at: insertedLesson.created_at,
    };

    return { content: formatted, lesson: formatted };
  }

  public async updateContent(id: number, data: Partial<StoredContent>): Promise<any | null> {
    const contentId = Number(id);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      const nowIso = new Date().toISOString();
      let updated: any = null;
      const seedC = this.seedContents.find((c: any) => Number(c.id) === contentId);
      if (seedC) {
        Object.assign(seedC, data, { updated_at: nowIso });
        updated = seedC;
      }
      for (const exp of this.seedExperiences) {
        for (const mod of exp.modules || []) {
          const lesson = (mod.lessons || []).find((l: any) => Number(l.id) === contentId);
          if (lesson) {
            Object.assign(lesson, data, { updated_at: nowIso });
            if (!updated) updated = lesson;
          }
        }
      }
      return updated;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const payload: Record<string, any> = { updated_at: new Date().toISOString() };
      if (data.title !== undefined) payload.title = data.title;
      if (data.description !== undefined) payload.description = data.description;
      if (data.content_type !== undefined) payload.content_type = data.content_type;
      if (data.media_url !== undefined || data.video_url !== undefined) {
        const resolvedUrl = data.media_url !== undefined ? data.media_url : data.video_url;
        payload.media_url = resolvedUrl;
        payload.video_url = resolvedUrl;
      }
      if (data.media_duration_seconds !== undefined) {
        payload.media_duration_seconds = Number(data.media_duration_seconds);
      }
      if (data.attachment_url !== undefined) payload.attachment_url = data.attachment_url;
      if (data.text_body !== undefined || (data as any).content !== undefined) {
        payload.text_body = data.text_body !== undefined ? data.text_body : (data as any).content;
      }
      if (data.is_free_preview !== undefined) payload.is_free_preview = Boolean(data.is_free_preview);
      if (data.status !== undefined) payload.status = data.status;
      if (data.metadata !== undefined) payload.metadata = data.metadata;

      const { data: updated, error } = await sb.from('contents').update(payload).eq('id', contentId).select().single();
      if (error) this.handleSupabaseError('Erro ao atualizar conteúdo', error);
      return updated;
    }

    const payload: any = {};
    if (data.title) payload.title = data.title;
    if (data.text_body || (data as any).content) payload.content = data.text_body || (data as any).content;
    if (data.video_url || data.media_url) payload.video_url = data.video_url || data.media_url;
    if (data.attachment_url !== undefined) payload.attachment_url = data.attachment_url;

    const { data: updated, error } = await sb.from('lessons').update(payload).eq('id', contentId).select().single();
    if (error) this.handleSupabaseError('Erro ao atualizar aula', error);
    return updated;
  }

  public async deleteContent(id: number, force = false): Promise<{ success: boolean; message: string; used_in?: any[] }> {
    const contentId = Number(id);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      const idx = this.seedContents.findIndex((c: any) => Number(c.id) === contentId);
      if (idx !== -1) this.seedContents.splice(idx, 1);
      for (const exp of this.seedExperiences) {
        for (const mod of exp.modules || []) {
          mod.lessons = (mod.lessons || []).filter((l: any) => Number(l.id) !== contentId);
        }
      }
      return { success: true, message: 'Conteúdo excluído com sucesso!' };
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const { data: links } = await sb.from('module_contents').select('*').eq('content_id', contentId);
      if (links && links.length > 0 && !force) {
        return {
          success: false,
          message: `Este conteúdo está sendo utilizado em ${links.length} módulo(s). Desvincule-o antes de excluir ou utilize exclusão forçada.`,
        };
      }

      await sb.from('module_contents').delete().eq('content_id', contentId);
      const { error } = await sb.from('contents').delete().eq('id', contentId);
      return { success: !error, message: error ? error.message : 'Conteúdo excluído com sucesso!' };
    }

    const { error } = await sb.from('lessons').delete().eq('id', contentId);
    return { success: !error, message: error ? error.message : 'Conteúdo excluído com sucesso!' };
  }

  public async attachContentToModule(moduleId: number, contentId: number): Promise<any> {
    const modId = Number(moduleId);
    const cId = Number(contentId);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      const content = this.seedContents.find((c: any) => Number(c.id) === cId);
      if (!content) return { error: 'Conteúdo não encontrado na biblioteca global' };
      for (const exp of this.seedExperiences) {
        const mod = (exp.modules || []).find((m: any) => Number(m.id) === modId);
        if (mod) {
          if (!Array.isArray(mod.lessons)) mod.lessons = [];
          const orderIndex = mod.lessons.length + 1;
          const attached = { ...content, module_id: modId, order_index: orderIndex };
          mod.lessons.push(attached);
          return attached;
        }
      }
      return { error: 'Módulo não encontrado' };
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const { data: mod } = await sb.from('modules').select('*').eq('id', modId).single();
      if (!mod) return { error: 'Módulo não encontrado' };

      const { data: content } = await sb.from('contents').select('*').eq('id', cId).single();
      if (!content) return { error: 'Conteúdo não encontrado na biblioteca global' };

      const { data: moduleLinks } = await sb.from('module_contents').select('id').eq('module_id', modId);
      const orderIndex = (moduleLinks?.length || 0) + 1;

      await sb.from('module_contents').insert({
        module_id: modId,
        content_id: cId,
        order_index: orderIndex,
      });

      return {
        ...content,
        module_id: modId,
        order_index: orderIndex,
      };
    }

    // Com lessons, se a aula já está no módulo, retorna ok, senão duplica para o módulo
    const { data: l } = await sb.from('lessons').select('*').eq('id', cId).single();
    if (!l) return { error: 'Aula não encontrada' };

    const { data: existingInMod } = await sb.from('lessons').select('id').eq('module_id', modId);
    const orderIndex = (existingInMod?.length || 0) + 1;

    const { data: attached, error } = await sb.from('lessons').insert({
      module_id: modId,
      title: l.title,
      content: l.content,
      video_url: l.video_url,
      attachment_url: l.attachment_url,
      order_index: orderIndex,
    }).select().single();

    if (error) return { error: error.message };
    return attached;
  }

  public async detachContentFromModule(moduleId: number, contentId: number): Promise<boolean> {
    const modId = Number(moduleId);
    const cId = Number(contentId);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      for (const exp of this.seedExperiences) {
        const mod = (exp.modules || []).find((m: any) => Number(m.id) === modId);
        if (mod && Array.isArray(mod.lessons)) {
          mod.lessons = mod.lessons.filter((l: any) => Number(l.id) !== cId);
          return true;
        }
      }
      return false;
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      const { error } = await sb.from('module_contents').delete().match({ module_id: modId, content_id: cId });
      return !error;
    }

    const { error } = await sb.from('lessons').delete().match({ module_id: modId, id: cId });
    return !error;
  }

  public async reorderModuleContents(moduleId: number, contentIds: number[]): Promise<any[]> {
    const modId = Number(moduleId);
    const sb = this.getSupabaseFn?.();
    if (!sb) {
      if (isSupabaseConfigured()) throw new DatabaseUnavailableError();
      for (const exp of this.seedExperiences) {
        const mod = (exp.modules || []).find((m: any) => Number(m.id) === modId);
        if (mod && Array.isArray(mod.lessons)) {
          contentIds.forEach((cid, i) => {
            const lesson = mod.lessons.find((l: any) => Number(l.id) === Number(cid));
            if (lesson) lesson.order_index = i + 1;
          });
          mod.lessons.sort((a: any, b: any) => a.order_index - b.order_index);
          return mod.lessons;
        }
      }
      return [];
    }

    const useExpTable = await this.checkExperiencesTable(sb);

    if (useExpTable) {
      for (let i = 0; i < contentIds.length; i++) {
        await sb.from('module_contents').update({ order_index: i + 1 }).match({ module_id: modId, content_id: Number(contentIds[i]) });
      }
      return this.getAllContents();
    }

    for (let i = 0; i < contentIds.length; i++) {
      await sb.from('lessons').update({ order_index: i + 1 }).match({ module_id: modId, id: Number(contentIds[i]) });
    }

    const { data: updated } = await sb.from('lessons').select('*').eq('module_id', modId).order('order_index', { ascending: true });
    return updated || [];
  }
}

export const pedagogicalStore = new PedagogicalStore();
