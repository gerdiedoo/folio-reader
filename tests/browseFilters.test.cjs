const assert=require('node:assert/strict');const {test}=require('node:test');
const {loadTypeScript:load}=require('./loadTypeScript.cjs');
const {browseLanguage,languageMatches,languageIso}=load('./src/lib/browseFilters.ts');
test('language filters match ISO aliases, names and regional variants without assigning unknown languages to English',()=>{
 for(const value of ['en','eng','English','en-US','EN_gb'])assert.equal(browseLanguage(value),'en');
 for(const value of ['fra','fre','fr-CA','French'])assert.equal(browseLanguage(value),'fr');
 assert.equal(languageIso('en'),'eng');assert.equal(languageIso('fr'),'fre');assert.equal(languageIso('any'),'');
 assert.equal(languageMatches({languages:['spa','eng']},'en'),true);assert.equal(languageMatches({languages:['French']},'fr'),true);
 assert.equal(languageMatches({languages:['spa']},'en'),false);assert.equal(languageMatches({},'en'),false);assert.equal(languageMatches({},'any'),true);
 assert.equal(browseLanguage('en OR *:*'),'any');
});
