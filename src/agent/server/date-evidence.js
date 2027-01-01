import 'server-only';

export const dateEvents = ['founding', 'employment_start', 'employment_end', 'education_start', 'education_end'];
const year = '(?:18|19|20|21)\\d{2}';
const month = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|january|february|march|april|may|june|july|august|september|october|november|december';
const datePattern = `\\b(?:${year}-\\d{2}-\\d{2}|(?:(?:\\d{1,2} de )?(?:${month}) de |(?:${month}) (?:\\d{1,2},? )?|a (?:principios|mediados|finales) de |(?:early|mid|late)[ -])?${year})\\b`;
const eventLabels = {
  es: { founding: 'Fundación', employment_start: 'Inicio del empleo', employment_end: 'Fin del empleo', education_start: 'Inicio de los estudios', education_end: 'Fin de los estudios' },
  en: { founding: 'Founding', employment_start: 'Employment start', employment_end: 'Employment end', education_start: 'Education start', education_end: 'Education end' },
};
const periodPhrases = {
  employment_start: 'me incorpore a|(?:empece|comence) a trabajar en|joined|started working at',
  employment_end: 'deje de trabajar en|sali de|left|stopped working at',
  education_start: '(?:empece|comence) a estudiar en|ingrese a|enrolled at|started studying at',
  education_end: 'me gradue de|egrese de|termine mis estudios en|graduated from|finished studying at',
};

function fold(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ');
}

function yearOf(text) {
  return text.match(new RegExp(year))?.[0];
}

export function asksForDate(text) {
  const value = fold(text).replace(/^(?:cuando (?:puedas|tengas tiempo|te sea posible)|when (?:you can|you have time))\b[\s,;]+/, '');
  if (/\b(?:public\w*|published)\b/.test(value) && /\b(?:articulo|article|post)\b/.test(value)) return false;
  return /(?:^|[¿?.!]\s*|\by\s+|\band\s+)(?:y\s+|and\s+)?(?:desde\s+)?(?:cuando|when)\b/.test(value)
    || /\b(?:what year|que ano|que fecha|fecha de fundacion|founding date|fecha de inicio|start date|graduation date|cuando (?:fundo|cofundo|empezo|inicio|se graduo)|when (?:did|was))\b/.test(value)
    || (Boolean(yearOf(value)) && asksToVerifyDate(value));
}

export function asksToVerifyDate(text) {
  return /\b(?:de donde|de que fuente|que fuente|por que dijiste|es correcto|verifica|where did|what source|why did you say|verify)\b/.test(fold(text));
}

function textualDates(text, target) {
  const name = RegExp.escape(fold(target.entity));
  const active = '(?:co[- ]?)?(?:funde|fundo|fundaron|founded)';
  const passive = '(?:co[- ]?)?(?:fundada|fundado|founded)';
  const relation = target.event === 'founding'
    ? `${active}\\s+(?:a\\s+|la empresa\\s+|the company\\s+)?${name}|${name}\\s+(?:fue|was|se)\\s+(?:${passive}|fundo)|(?:fundacion de|founding of)\\s+${name}`
    : `(?:${periodPhrases[target.event]})\\s+${name}`;
  const tiedToEntity = new RegExp(`\\b(?:${relation})(?![\\p{L}\\p{N}])`, 'u');
  const clauses = text.split(/\n+|[;!?]+|(?<=\.)\s+|,\s+(?:y|and)\s+|\s+(?:y|and)\s+(?=(?:en \d|in \d|a finales|a principios|(?:co)?fund))|\s+(?:pero|but)\s+/i);
  return clauses.flatMap((clause) => {
    const normalized = fold(clause);
    const uncertain = /\b(?:no|nunca|jamas|not|never|unless|if|would|habria|podria|supuestamente|presuntamente|reportedly|por confirmar|sin confirmar|pendiente de confirmacion|unconfirmed)\b/;
    if (uncertain.test(normalized) || /\bsi\b/i.test(clause)) return [];
    const event = normalized.match(tiedToEntity);
    if (!event) return [];
    const dates = clause.match(new RegExp(datePattern, 'giu')) ?? [];
    if (dates.length !== 1) return [];
    const date = normalized.match(new RegExp(datePattern, 'u'));
    if (!date) return [];
    const dateBeforeEvent = date.index < event.index;
    const between = dateBeforeEvent
      ? normalized.slice(date.index + date[0].length, event.index)
      : normalized.slice(event.index + event[0].length, date.index);
    const joinsDate = dateBeforeEvent
      ? /^[\s,:(]*(?:ulises(?: sanchez)?|i|he)?[\s,:(]*$/
      : /^[\s,:(]*(?:(?:en|el|in|on|desde)\s+)?$/;
    if (!joinsDate.test(between)) return [];
    return dates;
  });
}

function resumePeriodDates(text, target) {
  if (target.event === 'founding') return [];
  const employment = /^(?:experiencia(?: (?:profesional|laboral))?|empleo|(?:professional|work) experience|employment(?: history)?)\s*:?$/;
  const education = /^(?:educacion|formacion(?: academica)?|estudios|education|academic background)\s*:?$/;
  const otherHeading = /^(?:habilidades|tecnologias|proyectos|skills|projects|languages|idiomas|certific\w+)\s*:?$/;
  const range = new RegExp(`\\b(${year})\\s*[-–—]\\s*(${year}|actualidad|presente|present)(?=[\\s,.)]|$)`, 'i');
  const wantedSection = target.event.startsWith('employment_') ? 'employment' : 'education';
  const name = fold(target.entity);
  let section;
  const dates = [];
  for (const line of text.split(/\r?\n/)) {
    const entry = fold(line.trim());
    if (employment.test(entry)) section = 'employment';
    else if (education.test(entry)) section = 'education';
    else if (otherHeading.test(entry)) section = undefined;
    else if (section === wantedSection) {
      const fields = line.trim().split(/\s*[|·\t]\s*|\s{2,}/).map(fold);
      const period = fields.find((field) => range.test(field))?.match(range);
      if (fields.length < 3 || !period || !fields.includes(name)) continue;
      const date = target.event.endsWith('_start') ? period[1] : period[2];
      if (yearOf(date) === date) dates.push(date);
    }
  }
  return dates;
}

function mentionedYear(value, target, targets, allowUnnamed = false) {
  if (!value) return undefined;
  const text = fold(value);
  const names = [...new Set(targets.map(({ entity }) => fold(entity)))].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map((name) => RegExp.escape(name)).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  const matches = [...text.matchAll(pattern)];
  const candidates = new Set();
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    if (match[0] !== fold(target.entity)) continue;
    const rest = text.slice(match.index + match[0].length, matches[i + 1]?.index).split(/[.!?;]/, 1)[0];
    const years = [...new Set(rest.match(new RegExp(year, 'g')) ?? [])];
    if (years.length === 1) candidates.add(years[0]);
  }
  if (!candidates.size && names.length === 1 && (matches.length === 1 || allowUnnamed && !matches.length)) {
    const years = [...new Set(text.match(new RegExp(year, 'g')) ?? [])];
    if (years.length === 1) candidates.add(years[0]);
  }
  return candidates.size === 1 ? [...candidates][0] : undefined;
}

function structuredDate(target, about) {
  const isJob = target.event.startsWith('employment_');
  const entries = isJob ? about?.experience : about?.education;
  const key = target.event.endsWith('_start') ? 'startYear' : 'endYear';
  const matches = (entries ?? []).filter((entry) => [entry?.name, isJob ? entry?.jobTitle : entry?.studyCenter]
    .some((value) => typeof value === 'string' && fold(value) === fold(target.entity)));
  const years = [...new Set(matches.map((entry) => String(entry.years?.[key])).filter((value) => new RegExp(`^${year}$`).test(value)))];
  return years.length === 1 ? years : [];
}

function samePeriod(first, second) {
  const sharedYear = yearOf(first);
  return sharedYear === yearOf(second) && (fold(first) === fold(second) || first === sharedYear || second === sharedYear);
}

function businessWithoutFounder(target, ownerNames, request) {
  if (target.event !== 'founding') return undefined;
  const words = target.entity.trim().split(/\s+/);
  const prefix = ownerNames.find((name) => fold(target.entity.trim()).startsWith(`${name} `));
  if (!prefix) return undefined;

  const entity = words.slice(prefix.split(' ').length).join(' ');
  const founder = RegExp.escape(prefix);
  const business = RegExp.escape(fold(entity));
  const phrase = new RegExp(`\\b(?:(?:co)?fundo ${founder}|${founder} (?:co[- ]?)?found(?:ed)?) ${business}(?![\\p{L}\\p{N}])`, 'u');
  return phrase.test(fold(request)) ? { ...target, entity } : undefined;
}

export function answerDates({ targets, about, resume, aboutSource, resumeSource, resumeOnly, verify, request, previousAssistant, locale }) {
  const es = locale === 'es';
  const used = new Map();
  const lines = [];
  let corrected = false;
  const owner = fold(about?.profile?.fullName || 'Ulises Sánchez');
  const ownerNames = [owner, owner.split(' ')[0]];
  const requested = targets.filter(({ entity, event }) => event !== 'founding' || !ownerNames.includes(fold(entity)));
  const biography = about?.profile?.biography ?? '';

  function datesFor(target) {
    const siteDates = resumeOnly ? [] : target.event === 'founding'
      ? textualDates(biography, target)
      : structuredDate(target, about);
    const fileDates = (resume?.pages ?? []).flatMap(({ text }) => typeof text === 'string'
      ? [...textualDates(text, target), ...resumePeriodDates(text, target)] : []);
    return [...new Set(siteDates)].map((date) => ({ date, source: aboutSource }))
      .concat([...new Set(fileDates)].map((date) => ({ date, source: resumeSource })));
  }

  function resolveTarget(target) {
    const dates = datesFor(target);
    const alternate = dates.length ? undefined : businessWithoutFounder(target, ownerNames, request);
    if (!alternate) return { target, dates };

    const evidence = datesFor(alternate);
    return evidence.length ? { target: alternate, dates: evidence } : { target, dates };
  }

  function resolveSelection(original) {
    const result = resolveTarget(original);
    if (result.dates.length || !fold(request).includes(fold(original.entity))) return [result];

    const entities = original.entity.split(/\s+(?:y|e|and)\s+|,\s*/i).map((value) => value.trim()).filter(Boolean);
    if (entities.length < 2 || entities.length > 4) return [result];
    const separate = entities.map((entity) => resolveTarget({ ...original, entity }));
    return separate.every(({ dates }) => dates.length) ? separate : [result];
  }

  const selected = new Map((requested.length ? requested : targets).flatMap(resolveSelection)
    .map((result) => [`${result.target.event}:${fold(result.target.entity)}`, result]));
  const selectedTargets = [...selected.values()].map(({ target }) => target);

  for (const { target, dates } of selected.values()) {
    if (!dates.length) {
      lines.push(es ? `No encontré una fecha confirmada para **${target.entity}**.` : `I couldn't verify a date for **${target.entity}**.`);
      continue;
    }
    const priorYear = verify ? mentionedYear(previousAssistant, target, selectedTargets) : undefined;
    const claimedYear = verify ? mentionedYear(request, target, selectedTargets, true) ?? priorYear : undefined;
    if (claimedYear && dates.every(({ date }) => yearOf(date) !== claimedYear)) {
      corrected = true;
      const mentioned = priorYear === claimedYear && fold(previousAssistant ?? '').includes(fold(target.entity));
      const entity = selected.size > 1 ? ` (${target.entity})` : '';
      lines.push(es
        ? `No encontré respaldo para el **${claimedYear}**${mentioned ? ' que mencioné antes' : ''}${entity}.`
        : `I couldn't verify **${claimedYear}**${mentioned ? ' from my earlier reply' : ''}${entity}.`);
    }
    const precise = dates.reduce((best, next) => next.date.length > best.date.length ? next : best);
    const supported = dates.every(({ date }) => samePeriod(date, precise.date)) ? [precise] : dates;
    const statements = supported.map(({ date, source }) => {
      used.set(source.url, source);
      return `**${date}** (${source.title})`;
    });
    lines.push(`**${target.entity}** · ${eventLabels[locale][target.event]} — ${statements.join(es ? ' y ' : ' and ')}.`);
  }

  if (verify && !corrected) lines.unshift(es
    ? 'No puedo confirmar la procedencia de mi respuesta anterior. Estas son las fechas que puedo comprobar ahora.'
    : "I can't confirm where my earlier answer came from. These are the dates I can verify now.");
  return { lines, sources: [...used.values()] };
}
