// Swedish is the source language, everything else gets English
const EN = {
    // page
    'seglingssimulator': 'sailing simulator',
    'Seglingsvy, dra för att panorera': 'Sailing view, drag to look around',
    'Riggar båten …': 'Rigging the boat …',
    'Kamera': 'Camera',
    'Drönare': 'Drone',
    'Rundtur': 'Tour',
    'Rorsman': 'Helm',
    'Plats': 'Seat',
    'Lovart': 'Windward',
    'Lä': 'Leeward',
    'Centrera vyn': 'Centre view',
    'Paus': 'Pause',
    'Börja om': 'Restart',
    'Dölj reglage': 'Hide controls',
    'Visa reglage': 'Show controls',
    '← → rodret · mellanslag midskepps · + − autopilot 10° · T slå · G gippa · C kamera · I instrument · dra och scrolla för vyn': '← → rudder · space midships · + − autopilot 10° · T tack · G gybe · C camera · I instruments · drag and scroll for the view',
    'Instrument och reglage': 'Instruments and controls',
    'Vindinstrument': 'Wind display',
    'Byt vindenhet': 'Change wind unit',
    'Fart': 'Boat speed',
    'knop': 'kn',
    'Krängning': 'Heel',
    'Avdrift': 'Leeway',
    'Roder': 'Rudder',
    'Logg': 'Log',
    'M': 'NM',
    'Slå': 'Tack',
    'Gippa': 'Gybe',
    'Ratt': 'Wheel',
    'Segel': 'Sails',
    'Storsegel': 'Mainsail',
    'Helt': 'Full',
    '1 rev': '1 reef',
    '2 rev': '2 reefs',
    'Nere': 'Down',
    'Autotrim': 'Auto trim',
    'Försegel': 'Headsail',
    'Inget': 'None',
    'Fock': 'Jib',
    'Gennaker': 'Asymmetric',
    'Storskot': 'Mainsheet',
    'Försegelskot': 'Headsail sheet',
    'Skotvagn': 'Traveller',
    'Kick': 'Kicker',
    'Väder': 'Weather',
    'Vind': 'Wind',
    'Vindriktning': 'Wind direction',
    'Byighet': 'Gustiness',
    'Våghöjd': 'Wave height',
    'Ljus': 'Light',
    'Dag': 'Day',
    'Kväll': 'Evening',
    'Mulet': 'Overcast',
    // readouts and messages
    ' %': '%',
    ' BB': ' P',
    ' SB': ' S',
    'Ö': 'E',
    'V': 'W',
    'Slår!': 'Tacking!',
    'Gippar!': 'Gybing!',
    'Rutten avbruten, du seglar': 'Route stopped, you are sailing',
    'hemskotat': 'hard in',
    'släppt': 'all out',
    ', bom ': ', boom ',
    'midskepps': 'centred',
    ' % lä': '% leeward',
    ' % lovart': '% windward',
    'För högt: fall av till ': 'Too high: bear away to ',
    'För lågt: lova till ': 'Too low: head up to ',
    'För högt i vinden: fall av': 'Too high: bear away',
    'Fladdrar: skota hem': 'Luffing: sheet in',
    'Drar platt läns': 'Drawing downwind',
    'Släpp mer skot': 'Ease out more',
    'Lite löst: skota hem': 'A bit soft: sheet in',
    'Fullt utsläppt': 'Fully eased',
    'Överskotat: släpp skot': 'Oversheeted: ease',
    'Lite hårt: släpp lite': 'A bit tight: ease a little',
    'Bra trim': 'Good trim',
    'Överriggad: släpp eller reva': 'Overpowered: ease or reef',
    'Kunde inte starta: ': 'Could not start: ',
};

// first supported language in the browser's preference list, ?lang=sv|en overrides
const pick = () => {
    const codes = [new URLSearchParams(location.search).get('lang'), ...(navigator.languages || [navigator.language])];
    return codes.map(c => String(c).toLowerCase().split('-')[0]).find(c => c === 'sv' || c === 'en') || 'en';
};

export const lang = pick();
export const tr = s => lang === 'sv' ? s : EN[s] ?? s;
export const num = (x, n) => {
    const s = x.toFixed(n).replace('-', '−');
    return lang === 'sv' ? s.replace('.', ',') : s;
};

export function translatePage() {
    if (lang === 'sv') { return; }
    document.documentElement.lang = lang;
    document.title = document.title.replace(/seglingssimulator$/, tr);
    document.querySelectorAll('[aria-label]').forEach(e => e.setAttribute('aria-label', tr(e.getAttribute('aria-label'))));
    document.querySelectorAll('[title]').forEach(e => { e.title = tr(e.title); });
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
        const n = walk.currentNode, s = n.data.trim();
        if (s) { n.data = n.data.replace(s, () => tr(s)); }
    }
}
