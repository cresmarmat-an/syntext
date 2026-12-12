export interface FuzzyMatch {
    score: number;
    // Indices into the candidate string that matched the query, ascending.
    positions: number[];
}

const SCORE_MATCH = 1;
const BONUS_CONSECUTIVE = 6;
const BONUS_WORD_START = 8;
const BONUS_BASENAME = 4;
const PENALTY_GAP = 0.15;
const PENALTY_LENGTH = 0.02;

const WORD_BOUNDARY = /[\\/_\-. ]/;

/*
    Scores `candidate` against `query` as a case-insensitive subsequence.
    Returns null when not every query character appears in order.
    Matches at word starts, consecutive runs and inside the file name rank higher.
*/
export function fuzzyMatch(query: string, candidate: string): FuzzyMatch | null {
    const needle = query.replace(/\s+/g, "").toLowerCase();
    if (needle.length === 0) {
        return { score: 0, positions: [] };
    }
    const haystack = candidate.toLowerCase();
    const basenameStart = Math.max(candidate.lastIndexOf("/"), candidate.lastIndexOf("\\")) + 1;

    const positions: number[] = [];
    let score = 0;
    let searchFrom = 0;
    let previous = -2;

    for (const char of needle) {
        const index = haystack.indexOf(char, searchFrom);
        if (index < 0) {
            return null;
        }
        score += SCORE_MATCH;
        if (index === previous + 1) {
            score += BONUS_CONSECUTIVE;
        } else if (previous >= 0) {
            score -= (index - previous - 1) * PENALTY_GAP;
        }
        if (isWordStart(candidate, index)) {
            score += BONUS_WORD_START;
        }
        if (index >= basenameStart) {
            score += BONUS_BASENAME;
        }
        positions.push(index);
        previous = index;
        searchFrom = index + 1;
    }

    score -= candidate.length * PENALTY_LENGTH;
    return { score, positions };
}

export interface RankedItem<T> {
    item: T;
    match: FuzzyMatch;
}

export function rankByFuzzy<T>(query: string, items: readonly T[], keyOf: (item: T) => string, limit: number): RankedItem<T>[] {
    const ranked: RankedItem<T>[] = [];
    for (const item of items) {
        const match = fuzzyMatch(query, keyOf(item));
        if (match !== null) {
            ranked.push({ item, match });
        }
    }
    ranked.sort((a, b) => b.match.score - a.match.score);
    return ranked.slice(0, limit);
}

function isWordStart(text: string, index: number): boolean {
    if (index === 0) {
        return true;
    }
    const previousChar = text.charAt(index - 1);
    const currentChar = text.charAt(index);
    if (WORD_BOUNDARY.test(previousChar)) {
        return true;
    }
    // camelCase boundary: lower followed by upper.
    return previousChar === previousChar.toLowerCase() && currentChar !== currentChar.toLowerCase();
}
