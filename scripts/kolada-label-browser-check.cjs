const assert = require('node:assert/strict');

async function verifyKoladaNames(page, catalog, name) {
  const note = page.locator('#questionLabelSource');
  assert.equal(await note.count(), 1, name+' source note');
  assert(await note.isVisible(), name+' visible source note');
  assert.match(await note.textContent(), /Resultat: SCB\. Frågebenämningar: Kolada/);
  const known = new Set(Object.values(catalog.questions).map(q => q.label));
  const select = page.locator('#question');
  if (await select.count()) {
    const options = await select.locator('option').evaluateAll(nodes =>
      nodes.map(o => ({key:o.value, label:o.textContent})));
    const questions = options.filter(o => Object.hasOwn(catalog.questions, o.key));
    assert(questions.length > 0, name+' question options');
    for (const o of questions) {
      assert.equal(o.label, catalog.questions[o.key].label, name+' '+o.key);
    }
  }
  if (name === 'index.html' || name === 'summary.html') {
    const labels = await page.locator('#rows tr td:nth-child(2)').allTextContents();
    assert(labels.length > 0, name+' question rows');
    for (const label of labels) assert(known.has(label), name+' unknown question label: '+label);
  }
  if (name === 'report.html') {
    const keys = ['TAB5878:1240','TAB5870:1100','TAB5879:470','TAB5874:1200',
                  'TAB5876:1220','TAB4470:020','TAB4470:040'];
    const expected = keys.map(k => catalog.questions[k].label);
    assert.deepEqual(await page.locator('#cards .tile h3').allTextContents(), expected);
    assert.deepEqual(await page.locator('#positionQuestion option').allTextContents(), expected);
  }
  console.log(name+' Kolada display labels PASS');
}
module.exports = {verifyKoladaNames};
