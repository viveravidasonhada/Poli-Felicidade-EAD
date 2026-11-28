# AUTENTICAÇÃO E MOTOR DE ACESSOS — POLI FELICIDADE EAD
**Documento Técnico de Implementação e Endurecimento (Fases 1 e 1.1)**

---

## 1. IDENTIDADE E MAPEAMENTO DE ENTIDADES

O sistema adota o **Supabase Auth** como a autoridade única e soberana de identidade:

* **Identificador de Identidade:** `auth.users.id` (UUID gerado pelo Supabase Auth).
* **Identificador Relacional da Aplicação:** `users.id` (BIGINT) e `profiles.user_id` (FK para `users.id`).

### Relação entre as tabelas:
```
[ Supabase Auth (auth.users) ]
       │ (UUID: id, email, encrypted_password)
       ▼
[ Tabela users ]
       │ (BIGINT: id, email, role, created_at)
       ▼
[ Tabela profiles ]
       │ (BIGINT: user_id, name, avatar_url, bio, xp, level)
       ▼
[ Tabela access_grants ]
         (BIGINT: user_id, experience_id, status, origin_type, valid_until)
```

### Sincronização e Resiliência:
* No momento do login ou chamada autenticada, o backend extrai o e-mail verificado pelo token JWT (`supabase.auth.getUser(token)`).
* O backend busca o registro correspondente em `users`. Se ainda não existir (ex: primeira autenticação após sign-up direto no Supabase), insere automaticamente o registro em `users` e inicializa o `profiles`.
* Caso a tabela `profiles` falhe momentaneamente, o sistema aplica fallback seguro para `{ xp: 0, level: 1 }`, impedindo que a sessão da usuária trave.

---

## 2. SESSÃO E ARMAZENAMENTO DE TOKENS

* **Armazenamento Seguro:** O SDK `@supabase/supabase-js` gerencia o ciclo de vida do Access Token e Refresh Token no `localStorage` do navegador com renovação automática (`autoRefreshToken: true`).
* **Transmissão:** Todas as requisições privadas enviam o Access Token no header HTTP `Authorization: Bearer <access_token>`.
* **Zero Credential Exposure:**
  * Senhas **nunca** são salvas no `localStorage`.
  * Tokens **nunca** são impressos em logs de servidor ou expostos como parâmetros de URL (`?token=...`).
  * A `SUPABASE_SERVICE_ROLE_KEY` reside exclusivamente no ambiente do servidor Node.js.

---

## 3. MOTOR DE DIREITOS DE ACESSO (`access_grants`)

O motor de acessos no backend (`canUserAccessExperience` e `canUserAccessContent`) é a autoridade central e determinística de liberação de conteúdo.

### Regras de Avaliação:
1. **Conteúdo em Degustação (`is_free_preview = true`):**
   * Liberado para qualquer visitante ou usuária, independentemente de login.
2. **Experiência Pública (`access_level = 'public'`):**
   * Conteúdo aberto sem necessidade de conta.
3. **Experiência Gratuita para Cadastradas (`access_level = 'free_registered'`):**
   * Exige autenticação (`req.user != null`). Não exige transação de compra.
4. **Experiência Paga / Fechada (`access_level = 'paid'`):**
   * Exige um registro ativo em `access_grants` com `status = 'active'` e `valid_until > NOW()` (ou `NULL` para vitalício).
   * Se `status` for `'expired'`, `'revoked'` ou `'paused'`, o acesso é **imediatamente negado**.
   * *Bypass de Administração:* Usuárias com `role = 'admin'` ou `'teacher'` possuem acesso irrestrito para gestão e suporte.
5. **Fallback Transitório para Usuárias Legadas:**
   * Caso a tabela `access_grants` ainda não contenha o registro migrado, o backend consulta a tabela legada `enrollments` (`status = 'active'`). Esse fallback opera exclusivamente para compatibilidade retroativa e não é utilizado em novos fluxos.

---

## 4. MATRIZ DE SEGURANÇA E CÓDIGOS HTTP

| Situação da Usuária | Recurso Solicitado | Status HTTP | Resposta / Ação |
| :--- | :--- | :---: | :--- |
| **Anônima (Sem Token)** | Conteúdo `is_free_preview = true` | `200 OK` | Entrega mídia normalmente |
| **Anônima (Sem Token)** | Conteúdo Protegido | `401 Unauthorized` | `{ error: 'Faça login para acessar...', code: 'UNAUTHORIZED' }` $\rightarrow$ Front-end convida a entrar ou criar conta |
| **Autenticada (Com Token)**| Experiência `free_registered` | `200 OK` | Entrega conteúdo com base na identidade |
| **Autenticada (Com Token)**| Experiência Paga SEM `access_grant` | `403 Forbidden` | `{ error: 'Você não possui acesso...', code: 'FORBIDDEN' }` $\rightarrow$ Front-end exibe botão de aquisição |
| **Autenticada (Com Token)**| Experiência Paga COM `access_grant` Ativo | `200 OK` | Entrega URLs completas de vídeo, anexo e texto |
| **Autenticada (Com Token)**| Experiência com Grant Expirado / Revogado | `403 Forbidden` | `{ error: 'Direito de acesso expirado/revogado', code: 'FORBIDDEN' }` |

---

## 5. PROTEÇÃO CONTRA ACESSO CRUZADO

* Os endpoints `/api/auth/me`, `/api/access/me` e `/api/contents/:id` obtêm a identidade do usuário **exclusivamente a partir do token JWT verificado** (`req.user.id`).
* Parâmetros manipulados pelo cliente (como `?userId=...` ou corpos de requisição com IDs forjados) são sumariamente ignorados pelo motor de autorização, impedindo que a Usuária B consuma dados ou conteúdos liberados para a Usuária A.
