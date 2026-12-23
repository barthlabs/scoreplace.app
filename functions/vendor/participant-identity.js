/* GERADO de src/domain/participant-identity.ts por scripts/build-domain.js. Não editar. */
"use strict";
/*
 * Contrato puro de identidade de participante.
 *
 * A identidade persistida de uma pessoa é o UID. Nome serve apenas de exibição
 * ou de identidade de convidado que ainda não tem conta. Este domínio não sabe
 * de DOM, Firestore ou cache de perfis: ele somente lê a forma estrutural que
 * as entradas de torneio já usam, para que cliente e motor de sorteio partam da
 * mesma definição de participante e de dupla.
 */
var ScoreplaceParticipantIdentity;
(function (ScoreplaceParticipantIdentity) {
    function uidOf(value) {
        if (value == null)
            return null;
        const uid = String(value).trim();
        return uid || null;
    }
    function nameOf(value) {
        return value == null ? '' : String(value).trim();
    }
    /**
     * Retorna cada UID estrutural uma vez, na ordem dos slots. Duplas carregam
     * p1Uid/p2Uid e entradas compostas carregam participants[]. UID vazio nunca
     * é identidade; convidados sem conta retornam uma lista vazia.
     */
    function participantUids(value) {
        if (!value || typeof value !== 'object')
            return [];
        const entry = value;
        const seen = new Set();
        const result = [];
        const add = (candidate) => {
            const uid = uidOf(candidate);
            if (!uid || seen.has(uid))
                return;
            seen.add(uid);
            result.push(uid);
        };
        add(entry.uid);
        add(entry.p1Uid);
        add(entry.p2Uid);
        if (Array.isArray(entry.participants)) {
            entry.participants.forEach((slot) => {
                if (slot && typeof slot === 'object')
                    add(slot.uid);
            });
        }
        return result;
    }
    ScoreplaceParticipantIdentity.participantUids = participantUids;
    /**
     * Cada SLOT DE PESSOA de uma entrada, com ou sem conta.
     *
     * ⛔ POR QUE NÃO BASTA `participantUids()`. Ele devolve só os UIDs, então numa
     * equipe composta `[{uid}, {displayName}]` o slot manual DESAPARECE. Quem
     * precisa saber "quantas pessoas existem aqui e quantas eu consigo medir"
     * — a análise de conta duplicada do organizador — teria de adivinhar a
     * diferença, e adivinhar aqui significa deixar gente de fora da contagem em
     * silêncio.
     *
     * ⛔ Slot VAZIO não vira slot: sem UID e sem nome é VAGA, não pessoa. Contar
     * vaga como "não medida" diria que faltou olhar alguém que não existe.
     *
     * Convidado sem conta é identidade legítima e limitada ao torneio; ele entra
     * com `uid: null` e o nome que o organizador escreveu. Nome NUNCA é
     * convertido em UID.
     */
    function participantSlots(value) {
        const slots = [];
        const vistosUid = new Set();
        const vistosManual = new Set();
        const add = (rawUid, rawManualId, rawName) => {
            const uid = uidOf(rawUid);
            const manualParticipantId = uidOf(rawManualId);
            const name = nameOf(rawName);
            if (!uid && !manualParticipantId && !name)
                return; // vaga, não pessoa
            if (uid) {
                if (vistosUid.has(uid))
                    return;
                vistosUid.add(uid);
                slots.push({ uid: uid, manualParticipantId: null, name: name });
                return;
            }
            if (manualParticipantId) {
                if (vistosManual.has(manualParticipantId))
                    return;
                vistosManual.add(manualParticipantId);
                slots.push({ uid: null, manualParticipantId, name });
                return;
            }
            // Um nome legado sem identificador continua legível, mas NÃO pode ser
            // deduplicado aqui. Duas pessoas chamadas Ana são duas vagas até que a
            // migração lhes atribua `manualParticipantId`; colapsá-las por texto
            // seria perder participante por mera homonímia.
            slots.push({ uid: null, manualParticipantId: null, name: name });
        };
        // Entrada TEXTUAL — a fila legada guarda nome solto. É pessoa, não lixo.
        if (typeof value === 'string') {
            add(null, null, value);
            return slots;
        }
        if (!value || typeof value !== 'object')
            return slots;
        const entry = value;
        if (Array.isArray(entry.participants) && entry.participants.length > 0) {
            // Equipe composta: `participants[]` MANDA sobre p1/p2.
            entry.participants.forEach((slot) => {
                if (typeof slot === 'string') {
                    add(null, null, slot);
                    return;
                }
                if (slot && typeof slot === 'object') {
                    const person = slot;
                    add(person.uid, person.manualParticipantId, person.displayName || person.name);
                }
            });
            return slots;
        }
        // Dupla tem um rótulo composto ("Ana / Bia") apenas para exibição. Contá-lo
        // como uma terceira pessoa somava uma inscrição fantasma por dupla na análise.
        // Em entrada estruturada, só os dois slots são pessoas.
        const hasPairSlots = Boolean(uidOf(entry.p1Uid) || uidOf(entry.p2Uid) ||
            uidOf(entry.p1ManualId) || uidOf(entry.p2ManualId) ||
            nameOf(entry.p1Name) || nameOf(entry.p2Name));
        if (hasPairSlots) {
            add(entry.p1Uid, entry.p1ManualId, entry.p1Name);
            add(entry.p2Uid, entry.p2ManualId, entry.p2Name);
            return slots;
        }
        add(entry.uid, entry.manualParticipantId, entry.displayName || entry.name);
        return slots;
    }
    ScoreplaceParticipantIdentity.participantSlots = participantSlots;
    /** Chaves por PESSOA da entrada, nunca por contato ou nome.
     *
     * Entrada histórica ainda sem UID/manualParticipantId não recebe chave. Ela
     * segue visível, mas qualquer operação mutável precisa primeiro passar pela
     * migração que cria um ID manual opaco a partir do registro físico. */
    function participantIdentityKeys(value) {
        return participantSlots(value).map((person) => {
            if (person.uid)
                return 'uid:' + person.uid;
            if (person.manualParticipantId)
                return 'manual:' + person.manualParticipantId;
            return '';
        }).filter(Boolean).sort();
    }
    ScoreplaceParticipantIdentity.participantIdentityKeys = participantIdentityKeys;
    /**
     * Chave estável de uma ENTRADA de torneio. É usada apenas onde a operação é
     * sobre a inscrição inteira (por exemplo, desfazer uma mesclagem de
     * categorias), portanto uma dupla precisa carregar os dois membros.
     *
     * Conta: `uid:<uid>`; convidado manual criado hoje:
     * `manual:<manualParticipantId>`. Registros históricos sem nenhum ID não
     * recebem chave de decisão: nome não é identidade e dois homônimos não podem
     * colidir. Eles seguem legíveis até a migração explícita.
     */
    function entryIdentityKey(value) {
        const members = participantIdentityKeys(value);
        if (!members.length)
            return '';
        return members.length === 1 ? members[0] : 'team:' + members.join('|');
    }
    ScoreplaceParticipantIdentity.entryIdentityKey = entryIdentityKey;
    /**
     * Uma dupla existe quando os dois slots estão ocupados por UID ou, no caso de
     * convidado sem conta, por nome. Uma barra no texto não transforma alguém em
     * dupla: ela é somente apresentação.
     */
    function entryTeamMembers(value) {
        if (!value || typeof value !== 'object')
            return null;
        const entry = value;
        if (Array.isArray(entry.participants) && entry.participants.length > 0) {
            return entry.participants
                .map((slot) => {
                if (!slot || typeof slot !== 'object')
                    return nameOf(slot);
                const person = slot;
                return nameOf(person.displayName) || nameOf(person.name);
            })
                .filter(Boolean);
        }
        const firstOccupied = Boolean(uidOf(entry.p1Uid) || nameOf(entry.p1Name));
        const secondOccupied = Boolean(uidOf(entry.p2Uid) || nameOf(entry.p2Name));
        if (!firstOccupied || !secondOccupied)
            return null;
        return [nameOf(entry.p1Name) || uidOf(entry.p1Uid) || '', nameOf(entry.p2Name) || uidOf(entry.p2Uid) || ''];
    }
    ScoreplaceParticipantIdentity.entryTeamMembers = entryTeamMembers;
    /**
     * Detecta a mesma pessoa em dois slots de um confronto. UID repetido é sempre
     * conflito; nome igual também é bloqueado porque um convidado digitado pode
     * representar a mesma conta sem carregar UID. Recebe o formato persistido de
     * jogo (arrays de integrantes/UIDs ou lados p1/p2). Não altera o jogo.
     */
    function duplicatePersonInMatch(value) {
        if (!value || typeof value !== 'object')
            return null;
        const match = value;
        if (match.isBye === true || match.isSitOut === true)
            return null;
        const slots = [];
        const sides = ['p1', 'p2'];
        sides.forEach((side) => {
            const teamKey = side === 'p1' ? 'team1' : 'team2';
            const uidKey = side === 'p1' ? 'team1Uids' : 'team2Uids';
            const objKey = side === 'p1' ? 'team1Obj' : 'team2Obj';
            const rawUids = Array.isArray(match[uidKey]) ? match[uidKey] : [];
            const rawTeam = match[teamKey];
            const rawSlotIds = Array.isArray(match[side === 'p1' ? 'team1SlotIds' : 'team2SlotIds'])
                ? match[side === 'p1' ? 'team1SlotIds' : 'team2SlotIds'] : [];
            const labelKey = side;
            let names = [];
            if (Array.isArray(rawTeam))
                names = rawTeam.map(nameOf);
            else {
                const obj = match[objKey] && typeof match[objKey] === 'object'
                    ? match[objKey] : null;
                if (obj && (nameOf(obj.p1Name) || nameOf(obj.p2Name))) {
                    names = [nameOf(obj.p1Name), nameOf(obj.p2Name)];
                }
                else {
                    const label = nameOf(match[labelKey]);
                    const parts = label.split(' / ').map(nameOf).filter(Boolean);
                    if (parts.length > 1 || rawUids.length <= 1)
                        names = parts;
                }
            }
            const obj = match[objKey] && typeof match[objKey] === 'object'
                ? match[objKey] : null;
            const objUids = obj ? [obj.p1Uid, obj.p2Uid] : [];
            const count = Math.max(names.length, rawUids.length, objUids.length);
            for (let index = 0; index < count; index++) {
                const label = names[index] || '';
                const uid = uidOf(rawUids[index]) || uidOf(objUids[index]) ||
                    (count === 1 ? uidOf(match[side + 'Uid']) : null);
                const objManual = obj ? uidOf(obj[index === 0 ? 'p1ManualId' : 'p2ManualId']) : null;
                const slotId = String(rawSlotIds[index] || '');
                const manualParticipantId = objManual || (slotId.startsWith('manual:') ? slotId.slice(7) : null);
                const sentinel = label.trim().toLocaleLowerCase();
                if (!uid && (!label || ['tbd', 'bye', 'bye (avança direto)', 'folga', 'w.o.', 'a definir'].includes(sentinel)))
                    continue;
                if (!uid && !label)
                    continue;
                slots.push({ uid: uid, manualParticipantId: manualParticipantId, label: label || uid || 'participante' });
            }
        });
        const byUid = new Map();
        const byManual = new Map();
        const byName = new Map();
        for (let index = 0; index < slots.length; index++) {
            const slot = slots[index];
            const uid = slot.uid || '';
            const manualId = slot.manualParticipantId || '';
            const normalizedName = slot.label.normalize('NFKC').trim().toLocaleLowerCase();
            const slotLabel = 'posição ' + (index + 1);
            if (uid && byUid.has(uid)) {
                const first = byUid.get(uid);
                return { kind: 'uid', firstSlot: first.slot, duplicateSlot: slotLabel, label: slot.label };
            }
            if (manualId && byManual.has(manualId)) {
                const first = byManual.get(manualId);
                return { kind: 'manual', firstSlot: first.slot, duplicateSlot: slotLabel, label: slot.label };
            }
            const sameName = normalizedName ? (byName.get(normalizedName) || []) : [];
            const nameCollision = sameName.find(first => !uid || !first.uid);
            if (nameCollision) {
                return { kind: 'name', firstSlot: nameCollision.slot, duplicateSlot: slotLabel, label: slot.label };
            }
            if (uid)
                byUid.set(uid, { slot: slotLabel, label: slot.label });
            if (manualId)
                byManual.set(manualId, { slot: slotLabel, label: slot.label });
            if (normalizedName) {
                const names = byName.get(normalizedName) || [];
                names.push({ slot: slotLabel, label: slot.label, uid: uid || null });
                byName.set(normalizedName, names);
            }
        }
        return null;
    }
    ScoreplaceParticipantIdentity.duplicatePersonInMatch = duplicatePersonInMatch;
})(ScoreplaceParticipantIdentity || (ScoreplaceParticipantIdentity = {}));
if (typeof module !== 'undefined' && module)
    module.exports = ScoreplaceParticipantIdentity;
