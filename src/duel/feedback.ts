export function colorCodeFeedback(code: number[], guess: number[]): Array<'correct' | 'wrong-position' | 'wrong'> {
  const feedback: Array<'correct' | 'wrong-position' | 'wrong'> = [];
  const codeUsed = new Array(code.length).fill(false);
  const guessUsed = new Array(code.length).fill(false);
  for (let i = 0; i < code.length; i++) {
    if (guess[i] === code[i]) {
      feedback[i] = 'correct';
      codeUsed[i] = true;
      guessUsed[i] = true;
    }
  }
  for (let i = 0; i < code.length; i++) {
    if (guessUsed[i]) continue;
    let found = false;
    for (let j = 0; j < code.length; j++) {
      if (!codeUsed[j] && guess[i] === code[j]) {
        feedback[i] = 'wrong-position';
        codeUsed[j] = true;
        found = true;
        break;
      }
    }
    if (!found) feedback[i] = 'wrong';
  }
  return feedback;
}

export function combinationFeedback(code: number[], guess: number[]): Array<'higher' | 'lower' | 'correct'> {
  return guess.map((n, i) => (n === code[i] ? 'correct' : code[i] > n ? 'higher' : 'lower'));
}
