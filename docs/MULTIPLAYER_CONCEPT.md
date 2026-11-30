# DartCounter Multiplayer & Authentication - Machbarkeitsstudie

**Version:** 1.0
**Datum:** 2026-01-19
**Status:** Konzeptphase - Noch nicht umgesetzt

---

## Inhaltsverzeichnis

1. [Executive Summary](#1-executive-summary)
2. [Ist-Analyse](#2-ist-analyse)
3. [Anforderungen](#3-anforderungen)
4. [Technologie-Evaluation](#4-technologie-evaluation)
5. [Architektur-Konzept](#5-architektur-konzept)
6. [Multiplayer-System](#6-multiplayer-system)
7. [Implementierungs-Roadmap](#7-implementierungs-roadmap)
8. [Kosten-Analyse](#8-kosten-analyse)
9. [Risiken & Mitigationen](#9-risiken--mitigationen)
10. [Empfehlung](#10-empfehlung)

---

## 1. Executive Summary

### Ziel
Erweiterung der DartCounter PWA um:
- **User-Authentication** (einfach, sicher, skalierbar)
- **Online-Multiplayer** via Einladungslinks
- **Echtzeit-Synchronisation** aller Spielzüge

### Empfohlene Lösung
**Supabase** als Backend-as-a-Service (BaaS) mit folgender Begründung:
- Integrierte Authentication (OAuth, Magic Links, Email/Password)
- PostgreSQL-Datenbank mit Row Level Security
- Realtime-Subscriptions via WebSockets out-of-the-box
- Kostenlos für kleine Projekte, skalierbar bei Wachstum
- Bereits in der App vorbereitet (`Player.supabaseId`, `Match.syncedToSupabase`)

### Timeline-Übersicht
| Phase | Beschreibung | Geschätzter Aufwand |
|-------|-------------|---------------------|
| Phase 1 | Supabase Setup & Auth | ~2-3 Tage |
| Phase 2 | Datenbank-Migration | ~2-3 Tage |
| Phase 3 | Einladungs-System | ~3-4 Tage |
| Phase 4 | Realtime-Multiplayer | ~5-7 Tage |
| Phase 5 | Polish & Testing | ~3-4 Tage |

---

## 2. Ist-Analyse

### Aktuelle Architektur

```
┌─────────────────────────────────────────────────────────┐
│                    DartCounter PWA                       │
├─────────────────────────────────────────────────────────┤
│  Nuxt 3  │  Pinia Stores  │  Vue Components            │
├─────────────────────────────────────────────────────────┤
│                    IndexedDB (Lokal)                     │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐    │
│  │ players │  │ matches │  │ active  │  │settings │    │
│  │         │  │         │  │ Games   │  │         │    │
│  └─────────┘  └─────────┘  └─────────┘  └─────────┘    │
└─────────────────────────────────────────────────────────┘
```

### Stärken der aktuellen Implementierung
- ✅ UUID-basierte IDs (verteilte Systeme-kompatibel)
- ✅ `Player.supabaseId` bereits vorbereitet
- ✅ `Match.syncedToSupabase` Flag existiert
- ✅ Saubere TypeScript-Interfaces
- ✅ PWA mit Offline-Funktionalität
- ✅ Professionelle Dart-Regeln implementiert

### Was fehlt
- ❌ Backend-Server
- ❌ User-Authentication
- ❌ Echtzeit-Kommunikation
- ❌ Cloud-Datenspeicherung
- ❌ Multiplayer-Logik

---

## 3. Anforderungen

### Funktionale Anforderungen

#### Authentication (AUTH)
| ID | Anforderung | Priorität |
|----|-------------|-----------|
| AUTH-1 | User kann sich registrieren (Email/Password) | Must |
| AUTH-2 | User kann sich einloggen | Must |
| AUTH-3 | "Magic Link" Login (passwordless) | Should |
| AUTH-4 | Social Login (Google, Apple) | Could |
| AUTH-5 | Lokale Spieler mit Account verknüpfen | Must |
| AUTH-6 | Gastmodus (ohne Account spielen) | Should |

#### Multiplayer (MP)
| ID | Anforderung | Priorität |
|----|-------------|-----------|
| MP-1 | Einladungslink generieren | Must |
| MP-2 | Link per WhatsApp/Email teilen | Must |
| MP-3 | Beitreten über Link (vor Spielstart) | Must |
| MP-4 | Host startet das Match | Must |
| MP-5 | Echtzeit-Score-Updates | Must |
| MP-6 | Spieler-Disconnect Handling | Should |
| MP-7 | Zuschauer-Modus | Could |
| MP-8 | Rematch-Funktion | Should |

#### Daten-Sync (SYNC)
| ID | Anforderung | Priorität |
|----|-------------|-----------|
| SYNC-1 | Match-History in Cloud speichern | Must |
| SYNC-2 | Offline-First Architektur beibehalten | Must |
| SYNC-3 | Konflikt-Auflösung bei Sync | Should |
| SYNC-4 | Selektive Sync (nur eigene Matches) | Should |

### Nicht-funktionale Anforderungen

| Kategorie | Anforderung |
|-----------|-------------|
| **Performance** | < 200ms Latenz für Score-Updates |
| **Skalierbarkeit** | Unterstützung von 1-1000 gleichzeitigen Spielen |
| **Sicherheit** | HTTPS, sichere Auth, keine Cheating-Möglichkeiten |
| **Verfügbarkeit** | 99% Uptime (akzeptabel für Hobby-Projekt) |
| **Kosten** | Kostenlos/minimal bei geringem Traffic |

---

## 4. Technologie-Evaluation

### Backend-as-a-Service Vergleich

| Kriterium | Supabase | Firebase | AWS Amplify | PlanetScale |
|-----------|----------|----------|-------------|-------------|
| **Datenbank** | PostgreSQL | NoSQL (Firestore) | DynamoDB | MySQL |
| **Auth** | ✅ Integriert | ✅ Integriert | ✅ Cognito | ❌ Extern |
| **Realtime** | ✅ WebSockets | ✅ WebSockets | ✅ AppSync | ❌ Extern |
| **Row Level Security** | ✅ Nativ | ⚠️ Rules | ⚠️ IAM | ❌ Nein |
| **Open Source** | ✅ Ja | ❌ Nein | ❌ Nein | ⚠️ Teilweise |
| **Self-Hosting** | ✅ Möglich | ❌ Nein | ❌ Nein | ❌ Nein |
| **Free Tier** | Großzügig | Limitiert | Komplex | Großzügig |
| **Nuxt Integration** | ✅ @nuxtjs/supabase | ✅ nuxt-vuefire | ⚠️ Manuell | ⚠️ Manuell |
| **Lernkurve** | Niedrig | Niedrig | Hoch | Mittel |
| **Vendor Lock-in** | Niedrig | Hoch | Sehr hoch | Mittel |

### Realtime-Technologie Vergleich

| Technologie | Latenz | Skalierung | Kosten | Komplexität |
|-------------|--------|------------|--------|-------------|
| **Supabase Realtime** | ~50-100ms | Automatisch | Inkludiert | Sehr niedrig |
| **Socket.io** | ~20-50ms | Manuell | Server-Kosten | Mittel |
| **Pusher** | ~50ms | Automatisch | Pay-per-message | Niedrig |
| **Ably** | ~50ms | Automatisch | Pay-per-message | Niedrig |
| **AWS API Gateway WS** | ~50ms | Automatisch | Pay-per-connection | Hoch |

### Empfehlung: Supabase

**Begründung:**

1. **Bereits vorbereitet**: Die App hat bereits Felder für Supabase-Integration
2. **All-in-One**: Auth + Database + Realtime in einem Service
3. **PostgreSQL**: Relationale Datenbank passt perfekt zu unseren Datenmodellen
4. **Row Level Security**: Feingranulare Zugriffskontrollen ohne Backend-Code
5. **Kostenlos starten**: Großzügiger Free Tier (500MB DB, 2GB Transfer, 50K Auth)
6. **Nuxt-Integration**: Offizielles `@nuxtjs/supabase` Modul
7. **Exit-Strategie**: Open Source, self-hostbar bei Bedarf

---

## 5. Architektur-Konzept

### Ziel-Architektur

```
┌─────────────────────────────────────────────────────────────────────┐
│                         DartCounter PWA                              │
├─────────────────────────────────────────────────────────────────────┤
│  Nuxt 3  │  Pinia Stores  │  Vue Components  │  Service Worker      │
├─────────────────────────────────────────────────────────────────────┤
│  useSupabase()  │  useAuth()  │  useMultiplayer()  │  useSync()     │
├─────────────────────────────────────────────────────────────────────┤
│                    IndexedDB (Offline-Cache)                         │
└───────────────────────────────┬─────────────────────────────────────┘
                                │
                    ┌───────────▼───────────┐
                    │   Supabase Platform   │
                    ├───────────────────────┤
                    │  ┌─────────────────┐  │
                    │  │  Auth Service   │  │
                    │  │  (JWT Tokens)   │  │
                    │  └─────────────────┘  │
                    │  ┌─────────────────┐  │
                    │  │   PostgreSQL    │  │
                    │  │  + RLS Policies │  │
                    │  └─────────────────┘  │
                    │  ┌─────────────────┐  │
                    │  │    Realtime     │  │
                    │  │  (WebSockets)   │  │
                    │  └─────────────────┘  │
                    │  ┌─────────────────┐  │
                    │  │  Edge Functions │  │
                    │  │  (Optional)     │  │
                    │  └─────────────────┘  │
                    └───────────────────────┘
```

### Datenbank-Schema (Supabase)

```sql
-- ============================================
-- AUTHENTICATION (via Supabase Auth)
-- ============================================
-- auth.users wird automatisch von Supabase verwaltet

-- ============================================
-- USER PROFILES (Erweiterung zu auth.users)
-- ============================================
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS Policy: User kann nur eigenes Profil bearbeiten
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view all profiles"
  ON public.profiles FOR SELECT
  USING (true);

CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id);

-- ============================================
-- PLAYERS (lokale Spieler, verknüpft mit User)
-- ============================================
CREATE TABLE public.players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  avatar TEXT,
  is_local BOOLEAN DEFAULT true,  -- Nur auf diesem Gerät
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  -- Aggregierte Stats (denormalisiert für Performance)
  games_played INTEGER DEFAULT 0,
  games_won INTEGER DEFAULT 0,
  total_darts INTEGER DEFAULT 0,
  highest_checkout INTEGER DEFAULT 0
);

-- Index für schnelle Owner-Abfragen
CREATE INDEX idx_players_owner ON public.players(owner_id);

-- RLS: User sieht eigene Spieler + Spieler in geteilten Matches
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own players"
  ON public.players FOR SELECT
  USING (owner_id = auth.uid());

CREATE POLICY "Users can manage own players"
  ON public.players FOR ALL
  USING (owner_id = auth.uid());

-- ============================================
-- MULTIPLAYER ROOMS (Einladungs-System)
-- ============================================
CREATE TABLE public.game_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Einladungs-Code (kurz, benutzerfreundlich)
  invite_code TEXT UNIQUE NOT NULL DEFAULT generate_invite_code(),

  -- Host (Ersteller)
  host_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- Spieleinstellungen
  game_mode TEXT NOT NULL CHECK (game_mode IN ('301', '501', '701')),
  double_in BOOLEAN DEFAULT false,
  double_out BOOLEAN DEFAULT true,
  sets INTEGER DEFAULT 1,
  legs INTEGER DEFAULT 1,

  -- Status
  status TEXT DEFAULT 'waiting' CHECK (status IN ('waiting', 'active', 'completed', 'cancelled')),
  max_players INTEGER DEFAULT 4,

  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,

  -- Ablaufzeit für wartende Räume (24h)
  expires_at TIMESTAMPTZ DEFAULT NOW() + INTERVAL '24 hours'
);

-- Funktion für kurzen Einladungscode (z.B. "DART-A7X9")
CREATE OR REPLACE FUNCTION generate_invite_code()
RETURNS TEXT AS $$
BEGIN
  RETURN 'DART-' || upper(substr(md5(random()::text), 1, 4));
END;
$$ LANGUAGE plpgsql;

-- Index für Einladungscode-Lookup
CREATE INDEX idx_game_rooms_invite_code ON public.game_rooms(invite_code);
CREATE INDEX idx_game_rooms_status ON public.game_rooms(status);

-- RLS Policies
ALTER TABLE public.game_rooms ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view active rooms by invite code"
  ON public.game_rooms FOR SELECT
  USING (status IN ('waiting', 'active'));

CREATE POLICY "Users can create rooms"
  ON public.game_rooms FOR INSERT
  WITH CHECK (host_id = auth.uid());

CREATE POLICY "Host can update own room"
  ON public.game_rooms FOR UPDATE
  USING (host_id = auth.uid());

-- ============================================
-- ROOM PARTICIPANTS (Spieler im Raum)
-- ============================================
CREATE TABLE public.room_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  player_id UUID REFERENCES public.players(id),

  -- Position im Spiel (0 = erster Spieler)
  player_order INTEGER NOT NULL,

  -- Status
  is_ready BOOLEAN DEFAULT false,
  is_connected BOOLEAN DEFAULT true,

  -- Spielstand
  remaining_score INTEGER,
  sets_won INTEGER DEFAULT 0,
  legs_won INTEGER DEFAULT 0,

  joined_at TIMESTAMPTZ DEFAULT NOW(),

  UNIQUE(room_id, player_order),
  UNIQUE(room_id, user_id)
);

CREATE INDEX idx_room_participants_room ON public.room_participants(room_id);

ALTER TABLE public.room_participants ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Participants can view room members"
  ON public.room_participants FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.game_rooms
      WHERE id = room_id AND status IN ('waiting', 'active')
    )
  );

CREATE POLICY "Users can join rooms"
  ON public.room_participants FOR INSERT
  WITH CHECK (user_id = auth.uid());

-- ============================================
-- TURNS (Spielzüge - für Realtime)
-- ============================================
CREATE TABLE public.turns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  participant_id UUID REFERENCES public.room_participants(id) ON DELETE CASCADE,

  -- Turn-Daten
  turn_number INTEGER NOT NULL,
  set_number INTEGER DEFAULT 1,
  leg_number INTEGER DEFAULT 1,

  -- Darts als JSONB Array
  darts JSONB NOT NULL DEFAULT '[]',

  -- Scores
  score_before INTEGER NOT NULL,
  score_after INTEGER NOT NULL,
  total_score INTEGER NOT NULL,

  -- Flags
  is_bust BOOLEAN DEFAULT false,
  is_checkout BOOLEAN DEFAULT false,

  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_turns_room ON public.turns(room_id);
CREATE INDEX idx_turns_participant ON public.turns(participant_id);

ALTER TABLE public.turns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Room participants can view turns"
  ON public.turns FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.room_participants
      WHERE room_id = turns.room_id AND user_id = auth.uid()
    )
  );

CREATE POLICY "Active player can insert turns"
  ON public.turns FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.room_participants
      WHERE id = participant_id AND user_id = auth.uid()
    )
  );

-- ============================================
-- COMPLETED MATCHES (Archiv)
-- ============================================
CREATE TABLE public.matches (
  id UUID PRIMARY KEY,  -- Gleiche ID wie game_room
  game_mode TEXT NOT NULL,

  -- Spieler (JSONB für Flexibilität)
  players JSONB NOT NULL,

  -- Ergebnis
  winner_id UUID,
  final_set_score TEXT,

  -- Alle Turns (für Replay)
  turns JSONB NOT NULL,

  -- Timestamps
  started_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL,
  duration INTEGER NOT NULL,  -- Millisekunden

  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own matches"
  ON public.matches FOR SELECT
  USING (
    players @> jsonb_build_array(jsonb_build_object('user_id', auth.uid()::text))
  );

-- ============================================
-- REALTIME SUBSCRIPTIONS SETUP
-- ============================================

-- Enable Realtime for specific tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.game_rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.room_participants;
ALTER PUBLICATION supabase_realtime ADD TABLE public.turns;

-- ============================================
-- CLEANUP FUNCTIONS
-- ============================================

-- Automatisches Löschen abgelaufener Räume
CREATE OR REPLACE FUNCTION cleanup_expired_rooms()
RETURNS void AS $$
BEGIN
  DELETE FROM public.game_rooms
  WHERE status = 'waiting' AND expires_at < NOW();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Scheduled Job (via pg_cron oder Supabase Edge Function)
-- SELECT cron.schedule('cleanup-rooms', '0 * * * *', 'SELECT cleanup_expired_rooms()');
```

### Composables-Struktur

```
composables/
├── useSupabase.ts          # Supabase Client Singleton
├── useAuth.ts              # Authentication Logic
│   ├── login()
│   ├── register()
│   ├── logout()
│   ├── resetPassword()
│   └── currentUser
│
├── useMultiplayer.ts       # Multiplayer Game Logic
│   ├── createRoom()
│   ├── joinRoom()
│   ├── leaveRoom()
│   ├── startGame()
│   ├── submitTurn()
│   └── subscribeToRoom()
│
├── useInvite.ts            # Einladungs-System
│   ├── generateInviteLink()
│   ├── parseInviteCode()
│   └── shareVia()
│
├── useSync.ts              # Offline-Sync
│   ├── syncMatches()
│   ├── syncPlayers()
│   └── resolveConflicts()
│
└── usePresence.ts          # Online-Status
    ├── trackPresence()
    └── getOnlinePlayers()
```

---

## 6. Multiplayer-System

### User Flow: Match erstellen und teilen

```
┌─────────────────────────────────────────────────────────────────┐
│                     HOST (Einladender)                           │
└─────────────────────────────────────────────────────────────────┘
        │
        ▼
   ┌─────────┐
   │ Neues   │
   │ Spiel   │
   └────┬────┘
        │
        ▼
   ┌─────────────────┐
   │ Game-Optionen   │  (501, Double Out, Best of 3 Sets, etc.)
   │ auswählen       │
   └────────┬────────┘
        │
        ▼
   ┌─────────────────┐
   │ "Online Match"  │  ← Neuer Button
   │ auswählen       │
   └────────┬────────┘
        │
        ▼
   ┌─────────────────┐
   │ Room erstellt   │  → Einladungscode: DART-A7X9
   │ Warte auf       │  → Link: dartcounter.app/join/DART-A7X9
   │ Mitspieler      │
   └────────┬────────┘
        │
        ▼
   ┌─────────────────┐
   │ Teilen via:     │
   │ • WhatsApp      │
   │ • Email         │
   │ • Link kopieren │
   └────────┬────────┘
        │
        ▼
   ┌─────────────────┐
   │ Lobby-Screen    │  → Zeigt verbundene Spieler
   │ (Realtime)      │  → "Warten auf Spieler..."
   └────────┬────────┘
        │
        │  (Spieler treten bei)
        ▼
   ┌─────────────────┐
   │ "Spiel starten" │  ← Nur Host kann starten
   │ Button          │
   └────────┬────────┘
        │
        ▼
   ┌─────────────────┐
   │ Multiplayer     │  → Realtime Score Updates
   │ Game läuft      │  → Turn-basiert
   └─────────────────┘


┌─────────────────────────────────────────────────────────────────┐
│                     GAST (Eingeladener)                          │
└─────────────────────────────────────────────────────────────────┘
        │
        ▼
   ┌─────────────────┐
   │ Link erhalten   │  dartcounter.app/join/DART-A7X9
   │ (WhatsApp/etc)  │
   └────────┬────────┘
        │
        ▼
   ┌─────────────────┐
   │ Link öffnen     │
   └────────┬────────┘
        │
        ├───────────────────────────┐
        │                           │
        ▼                           ▼
   ┌─────────────┐           ┌─────────────┐
   │ Eingeloggt? │           │ Nicht       │
   │ → Direkt    │           │ eingeloggt? │
   │   beitreten │           │ → Login/    │
   └──────┬──────┘           │   Register  │
        │                    └──────┬──────┘
        │                           │
        │  ◄────────────────────────┘
        │
        ▼
   ┌─────────────────┐
   │ Spieler         │  (Name, Avatar auswählen)
   │ auswählen       │
   └────────┬────────┘
        │
        ▼
   ┌─────────────────┐
   │ Room beitreten  │
   │ (Lobby-Screen)  │
   └────────┬────────┘
        │
        │  (Host startet Spiel)
        ▼
   ┌─────────────────┐
   │ Multiplayer     │
   │ Game läuft      │
   └─────────────────┘
```

### Realtime-Synchronisation

```typescript
// Beispiel: Turn-Synchronisation

// 1. Spieler wirft Darts und submittiert
const submitTurn = async (darts: Dart[]) => {
  const turn = {
    room_id: currentRoom.id,
    participant_id: myParticipant.id,
    turn_number: currentTurnNumber,
    darts: darts,
    score_before: myScore,
    score_after: calculateNewScore(darts),
    total_score: darts.reduce((sum, d) => sum + d.totalValue, 0),
    is_bust: checkBust(darts),
    is_checkout: checkCheckout(darts)
  }

  // Insert in Supabase → triggert Realtime Broadcast
  await supabase.from('turns').insert(turn)
}

// 2. Alle Clients subscriben auf Turn-Changes
const subscribeToTurns = () => {
  supabase
    .channel(`room:${roomId}`)
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'turns',
      filter: `room_id=eq.${roomId}`
    }, (payload) => {
      // Neuer Turn empfangen → UI aktualisieren
      handleNewTurn(payload.new)
    })
    .subscribe()
}

// 3. Presence für Online-Status
const trackPresence = () => {
  const channel = supabase.channel(`room:${roomId}`)

  channel.on('presence', { event: 'sync' }, () => {
    const state = channel.presenceState()
    updateOnlinePlayers(state)
  })

  channel.track({
    user_id: currentUser.id,
    online_at: new Date().toISOString()
  })
}
```

### Konflikt-Behandlung

| Szenario | Lösung |
|----------|--------|
| Zwei Spieler submittieren gleichzeitig | Server validiert Turn-Reihenfolge, ablehnen wenn nicht dran |
| Spieler disconnected während Turn | 30s Timeout, dann automatisch weiter |
| Host verlässt Spiel | Nächster Spieler wird Host |
| Ungültiger Score übermittelt | Server-seitige Validierung, Turn wird abgelehnt |

---

## 7. Implementierungs-Roadmap

### Phase 1: Supabase Setup & Authentication (2-3 Tage)

**Tasks:**
- [ ] Supabase Projekt erstellen
- [ ] `@nuxtjs/supabase` installieren und konfigurieren
- [ ] Environment Variables einrichten
- [ ] `useAuth.ts` Composable erstellen
- [ ] Login/Register UI-Komponenten
- [ ] Protected Routes einrichten
- [ ] Profil-Seite erstellen

**Deliverables:**
- User kann sich registrieren/einloggen
- Profil bearbeiten
- Session-Management funktioniert

### Phase 2: Datenbank-Migration (2-3 Tage)

**Tasks:**
- [ ] Supabase Datenbank-Schema anlegen (SQL oben)
- [ ] Row Level Security Policies aktivieren
- [ ] `players` Tabelle mit lokalen Spielern synchronisieren
- [ ] `useSync.ts` Composable erstellen
- [ ] IndexedDB ↔ Supabase Sync implementieren
- [ ] Konflikt-Auflösung für Offline-Änderungen

**Deliverables:**
- Lokale Spieler werden in Cloud gespeichert
- Bestehendes Offline-Verhalten bleibt erhalten
- Sync bei Internetverbindung

### Phase 3: Einladungs-System (3-4 Tage)

**Tasks:**
- [ ] `game_rooms` Tabelle erstellen
- [ ] `useInvite.ts` Composable
- [ ] "Online Match erstellen" Flow
- [ ] Join-Page (`/join/[code]`)
- [ ] Share-Funktionen (Web Share API, Fallback)
- [ ] Lobby-UI mit Spielerliste
- [ ] QR-Code Generator für Einladung

**Deliverables:**
- Host kann Raum erstellen
- Einladungslink funktioniert
- Spieler können beitreten
- Lobby zeigt alle Teilnehmer

### Phase 4: Realtime-Multiplayer (5-7 Tage)

**Tasks:**
- [ ] `useMultiplayer.ts` Composable
- [ ] Realtime Subscriptions einrichten
- [ ] Turn-Submission über Supabase
- [ ] Score-Validierung server-seitig
- [ ] Presence Tracking (Online-Status)
- [ ] Disconnect/Reconnect Handling
- [ ] Game-Completion und Match-Archivierung
- [ ] Edge Function für komplexe Validierung (optional)

**Deliverables:**
- Multiplayer-Spiel funktioniert in Echtzeit
- Scores synchronisieren auf allen Geräten
- Disconnect wird behandelt
- Match wird gespeichert

### Phase 5: Polish & Testing (3-4 Tage)

**Tasks:**
- [ ] Error Handling verbessern
- [ ] Loading States optimieren
- [ ] Offline-Fallback testen
- [ ] Performance-Optimierung
- [ ] E2E Tests für Multiplayer
- [ ] Dokumentation

**Deliverables:**
- Stabile Multiplayer-Erfahrung
- Gute UX bei Edge Cases
- Tests vorhanden

---

## 8. Kosten-Analyse

### Supabase Pricing (Stand 2025)

| Plan | Kosten | Inkludiert |
|------|--------|------------|
| **Free** | $0/Monat | 500MB DB, 2GB Transfer, 50K Auth Users, Unlimited API |
| **Pro** | $25/Monat | 8GB DB, 250GB Transfer, 100K Auth Users |
| **Team** | $599/Monat | Enterprise Features |

### Geschätzter Verbrauch (bei geringem Traffic)

| Ressource | Geschätzt | Free Tier Limit |
|-----------|-----------|-----------------|
| Database | ~50MB | 500MB ✅ |
| Auth Users | ~100 | 50,000 ✅ |
| Realtime Connections | ~10 gleichzeitig | Unbegrenzt ✅ |
| API Requests | ~10K/Monat | Unbegrenzt ✅ |
| Bandwidth | ~500MB/Monat | 2GB ✅ |

**Fazit:** Free Tier reicht für den Start vollkommen aus!

### Wann Upgrade nötig?

| Trigger | Free Tier | Pro Tier |
|---------|-----------|----------|
| Database > 500MB | ❌ | ✅ |
| Daily Active Users > 1000 | Grenzwertig | ✅ |
| Concurrent Realtime > 200 | Möglich langsam | ✅ |

---

## 9. Risiken & Mitigationen

| Risiko | Wahrscheinlichkeit | Impact | Mitigation |
|--------|-------------------|--------|------------|
| **Supabase Ausfall** | Niedrig | Hoch | Offline-First Architektur, lokales Spiel möglich |
| **Latenz zu hoch** | Mittel | Mittel | Optimistic Updates, Batch Writes |
| **Cheating** | Niedrig | Mittel | Server-seitige Validierung aller Turns |
| **Kosten steigen** | Niedrig | Niedrig | Monitoring, Self-Hosting Option |
| **Komplexität** | Mittel | Mittel | Schrittweise Implementation, gute Tests |
| **Concurrent Edit Konflikte** | Mittel | Niedrig | Turn-basiert = nur einer aktiv, Queue |

---

## 10. Empfehlung

### Go/No-Go Entscheidung

✅ **GO** - Die Implementierung ist machbar und sinnvoll.

### Begründung

1. **Technische Machbarkeit**: Supabase bietet alle benötigten Features out-of-the-box
2. **Kosten**: Kostenlos für den Start, skalierbar bei Wachstum
3. **Zeit**: Umsetzbar in ~15-20 Tagen mit einem Entwickler
4. **Risiko**: Gering durch Offline-First Design und Exit-Strategie
5. **Nutzen**: Erhöht App-Wert signifikant (Social Features)

### Nächste Schritte

1. **Sofort**: Supabase Account erstellen, Projekt anlegen
2. **Diese Woche**: Phase 1 (Auth) starten
3. **Review**: Nach Phase 2 (Sync) Architektur evaluieren
4. **Launch**: Nach Phase 5 Beta-Test mit ausgewählten Nutzern

### Alternative (Falls kein Multiplayer gewünscht)

Nur Authentication + Cloud-Sync ohne Realtime:
- Aufwand: ~7-10 Tage
- Benefit: Match-History auf allen Geräten, Backup

---

## Anhang

### Quellen & Referenzen

- [Supabase Documentation](https://supabase.com/docs)
- [Supabase Realtime Guide](https://supabase.com/docs/guides/realtime)
- [@nuxtjs/supabase Module](https://supabase.nuxtjs.org/)
- [Row Level Security](https://supabase.com/docs/guides/auth/row-level-security)
- [Web Share API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Share_API)

### Glossar

| Begriff | Erklärung |
|---------|-----------|
| **RLS** | Row Level Security - Datenbank-Policies für Zugriffskontrollen |
| **BaaS** | Backend-as-a-Service |
| **Realtime** | WebSocket-basierte Live-Updates |
| **Presence** | Online-Status Tracking |
| **Invite Code** | Kurzer, benutzerfreundlicher Code (z.B. "DART-A7X9") |

---

*Dokument erstellt: 2026-01-19*
*Letzte Aktualisierung: 2026-01-19*
