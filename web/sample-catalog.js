/* Hand-tagged sample films, so the app runs with no download.
   Line: title | year | genres | how well known 1-5 | how good 1-5 | traits (letters = trait, digit = strength 1-3) | series:number
   The "known", "good" and trait values are personal judgement calls, not IMDb scores. Edit them freely. */
(function (root) {
  const TRAITS = {
    sc: 'scary', go: 'gory', te: 'tense', tw: 'twisty', mb: 'mind-bending', fu: 'funny', dd: 'deadpan', si: 'silly',
    ro: 'romantic', sa: 'sad', wa: 'warm', ho: 'hopeful', da: 'dark', vi: 'violent', ac: 'action-packed', st: 'stylish',
    sl: 'slow-burning', tr: 'true to life', ep: 'epic', at: 'atmospheric', sr: 'satirical', hs: 'full of schemes',
    ca: 'about growing up', ff: 'family-friendly', lo: 'lonely', cl: 'clever', wd: 'weird'
  };
  const LINES = `
Friday the 13th|1980|Horror|5|3|sc2 go2 te2 at1|friday:1
Friday the 13th Part 2|1981|Horror|4|3|sc2 go2 te2 at1|friday:2
Halloween|1978|Horror,Thriller|5|5|sc3 te3 at2 sl1 st1
The Conjuring|2013|Horror|5|4|sc3 te2 at2 tr1|conjuring:1
The Conjuring 2|2016|Horror|4|4|sc3 te2 at2 tr1|conjuring:2
Insidious|2010|Horror|4|3|sc3 te2 at2 wd1|Insidious:1
Hereditary|2018|Horror,Drama|5|5|sc3 da3 sl3 at3 sa2 wd1
The Witch|2015|Horror|4|4|sc2 da2 sl3 at3 lo1
Midsommar|2019|Horror,Drama|5|4|sc2 da2 sl3 at2 wd3 go1 sa1
It Follows|2014|Horror|4|4|sc3 te2 at3 st2 lo1
The Descent|2005|Horror|4|4|sc3 te3 go2 da2
Scream|1996|Horror,Comedy|5|4|sc2 fu2 cl2 tw2 go1 sr2|scream:1
Scream 2|1997|Horror,Comedy|4|3|sc2 fu2 cl2 tw2 go1 sr2|scream:2
Ready or Not|2019|Horror,Comedy|4|4|te2 fu2 go2 sr2 da1
Shaun of the Dead|2004|Horror,Comedy|5|5|fu3 go2 cl2 wa1 si2|Three Flavours Cornetto trilogy:1
What We Do in the Shadows|2014|Horror,Comedy|4|5|fu3 dd3 si2 wa1 wd1
Get Out|2017|Horror,Thriller|5|5|sc2 te3 tw2 sr3 cl2
A Quiet Place|2018|Horror,Sci-fi|5|4|sc2 te3 wa1 sa1|A Quiet Place:1
Train to Busan|2016|Horror,Action|5|5|te3 ac2 sa2 sc2 sr1
Superbad|2007|Comedy|5|4|fu3 si2 wa1 ca2
Booksmart|2019|Comedy|4|4|fu3 wa2 ca3 cl1
Hot Fuzz|2007|Comedy,Action|5|5|fu3 cl3 ac2 sr2 go1
The Grand Budapest Hotel|2014|Comedy,Crime|5|5|fu2 dd3 st3 hs2 sa1 cl2
Palm Springs|2020|Comedy,Romance|4|4|fu2 ro2 mb2 cl2 ho1
Game Night|2018|Comedy,Crime|4|4|fu3 tw2 cl2 st1 te1
Step Brothers|2008|Comedy|5|3|fu3 si3
3 Idiots|2009|Comedy,Drama|5|5|fu2 wa3 ho3 ca2 sr1
Hunt for the Wilderpeople|2016|Comedy,Drama|4|5|fu2 dd2 wa3 ca2 ff2
The Nice Guys|2016|Comedy,Crime|4|5|fu3 st2 ac1 cl1 hs1 tw1
Groundhog Day|1993|Comedy,Romance|5|5|fu2 ro1 mb1 ho2 cl2 wa2
In Bruges|2008|Comedy,Crime|4|5|fu2 dd3 da2 sa2 vi1 lo1
Knives Out|2019|Comedy,Crime|5|5|fu2 tw3 cl3 sr2 wa1|knives:1
Glass Onion|2022|Comedy,Crime|5|4|fu2 tw3 cl2 sr3|knives:2
Se7en|1995|Thriller,Crime|5|5|da3 te3 tw2 at3 go1
Zodiac|2007|Thriller,Crime|5|5|sl3 te2 da2 tr3 at2
Prisoners|2013|Thriller,Crime|5|5|da3 te3 sl2 at2 sa1 tw1
Gone Girl|2014|Thriller,Drama|5|5|tw3 da2 te2 sr1 st1 cl2
Shutter Island|2010|Thriller|5|4|tw3 mb2 at3 da2 sa1
Nightcrawler|2014|Thriller,Crime|5|5|da2 te2 sr2 lo2 st1
Parasite|2019|Thriller,Drama|5|5|tw3 sr3 te2 da2 hs2 cl2 fu1
Oldboy|2003|Thriller,Action|5|5|da3 vi3 tw3 st2 lo1 wd1
Memento|2000|Thriller|5|5|mb3 tw3 cl3 da1 lo1
Uncut Gems|2019|Thriller,Crime|4|4|te3 da1 hs2 sr1
The Handmaiden|2016|Thriller,Romance|4|5|tw3 ro2 st3 hs2 da1
Searching|2018|Thriller|4|4|tw3 te2 cl2 sa1 wa1
Inception|2010|Sci-fi,Action|5|5|mb3 hs3 ac2 ep2 cl2 st1
Interstellar|2014|Sci-fi,Drama|5|5|ep3 sa2 ho2 mb2 lo1 wa1
Arrival|2016|Sci-fi,Drama|5|5|sl2 mb2 sa2 at2 ho1 cl1 lo1
Blade Runner 2049|2017|Sci-fi,Thriller|5|5|sl3 at3 st3 lo3 ep1 da1
Ex Machina|2014|Sci-fi,Thriller|5|5|sl2 te2 tw2 cl2 at2 lo1
Annihilation|2018|Sci-fi,Horror|4|4|wd3 at3 mb2 sc2 da1 lo1
The Matrix|1999|Sci-fi,Action|5|5|mb2 ac3 st3 cl2 ep1|matrix:1
The Matrix Reloaded|2003|Sci-fi,Action|5|3|mb1 ac3 st3 ep1|matrix:2
Dune: Part One|2021|Sci-fi|5|4|ep3 at3 sl2 st2 da1|dune:1
Dune: Part Two|2024|Sci-fi,Action|5|5|ep3 at3 ac2 st2 da2|dune:2
Edge of Tomorrow|2014|Sci-fi,Action|5|4|ac3 fu1 cl2 mb1 te1
Coherence|2013|Sci-fi,Thriller|3|4|mb3 te2 tw2 cl2 wd1
Her|2013|Sci-fi,Romance|5|5|lo3 ro2 sa2 wa1 sl1 st1
Everything Everywhere All at Once|2022|Sci-fi,Comedy|5|5|wd3 mb2 fu2 ac2 wa3 sa1
District 9|2009|Sci-fi,Action|5|4|sr2 ac2 te2 go1 da1
Mad Max: Fury Road|2015|Action|5|5|ac3 st3 ep2 wd1 te2 vi1
John Wick|2014|Action|5|4|ac3 vi2 st3 da1|wick:1
John Wick: Chapter 2|2017|Action|5|4|ac3 vi2 st3 da1|wick:2
The Raid|2011|Action|4|5|ac3 vi3 te3
The Dark Knight|2008|Action,Crime|5|5|ac2 da2 te3 ep2 tw1 hs1
RRR|2022|Action,Drama|5|5|ac3 ep3 si1 wa2 ho2 st1
Die Hard|1988|Action|5|5|ac3 te2 fu1 cl2|Die Hard:1
Mission: Impossible - Fallout|2018|Action|5|5|ac3 te2 tw1 hs2
Baby Driver|2017|Action,Crime|5|4|ac2 st3 hs2 ro1 fu1
Casino Royale|2006|Action,Thriller|5|5|ac2 te2 st2 ro1 tw1 hs1
Gladiator|2000|Action,Drama|5|5|ep3 ac2 sa2 vi2 ho1
The Godfather|1972|Crime,Drama|5|5|ep3 da2 sl2 st1 vi1 hs2 sa1|godfather:1
The Godfather Part II|1974|Crime,Drama|5|5|ep3 da2 sl2 st1 vi1 hs2 sa1 lo1|godfather:2
Goodfellas|1990|Crime,Drama|5|5|vi2 st2 fu1 tr3 da1 hs1 ep1
Heat|1995|Crime,Action|5|5|ep2 te2 lo2 ac2 hs3 st2 sl1
Pulp Fiction|1994|Crime,Comedy|5|5|dd2 fu2 vi2 st3 cl2 tw1
City of God|2002|Crime,Drama|5|5|vi2 tr3 ca2 da2 st2 ep1
No Country for Old Men|2007|Crime,Thriller|5|5|te3 da3 sl2 at2 lo2 vi1
The Departed|2006|Crime,Thriller|5|5|tw2 te3 vi2 da1 hs1
A Prophet|2009|Crime,Drama|3|5|da2 tr2 sl1 vi2 lo1 ca1 te2
Eastern Promises|2007|Crime,Thriller|4|4|da2 vi2 at2 tw1 sl1
Infernal Affairs|2002|Crime,Thriller|4|5|te3 tw2 st2 cl2 sa1|Infernal Affairs:1
Whiplash|2014|Drama|5|5|te3 da1 ca1 st1
Moonlight|2016|Drama,Romance|5|5|lo3 ca3 sl1 at2 sa2 ro1 tr1
Manchester by the Sea|2016|Drama|4|5|sa3 lo2 sl2 tr1 dd1
The Shawshank Redemption|1994|Drama,Crime|5|5|ho3 wa2 sa1 sl1 ep1
There Will Be Blood|2007|Drama|5|5|da3 ep3 sl3 lo2 at1
Good Will Hunting|1997|Drama|5|5|wa3 ho2 ca2 sa1 ro1
The Social Network|2010|Drama|5|5|cl3 tr2 sr1 lo1 st1 da1
Oppenheimer|2023|Drama|5|5|ep3 tr3 te2 da2 cl1
Past Lives|2023|Drama,Romance|4|5|ro3 sa2 lo2 sl2 wa1
The Holdovers|2023|Drama,Comedy|4|5|wa3 dd2 sa1 lo2 fu1 ca1
Shoplifters|2018|Drama,Crime|4|5|wa3 sa3 tr1 sl2
Before Sunrise|1995|Romance,Drama|5|5|ro3 wa2 sl1 cl1 lo1|before:1
Before Sunset|2004|Romance,Drama|4|5|ro3 wa1 sa1 cl1 lo1|before:2
When Harry Met Sally...|1989|Romance,Comedy|5|5|ro3 fu3 wa2 cl1
Pride & Prejudice|2005|Romance,Drama|5|5|ro3 wa2 st1 at1 cl1
Eternal Sunshine of the Spotless Mind|2004|Romance,Sci-fi|5|5|ro3 mb3 sa2 lo2 wd1
In the Mood for Love|2000|Romance,Drama|4|5|ro3 lo3 sl3 st3 at2 sa2
About Time|2013|Romance,Comedy|5|4|ro2 wa3 ho2 fu1 sa1 mb1
Crazy Rich Asians|2018|Romance,Comedy|5|3|ro2 fu2 wa2 st2
La La Land|2016|Romance,Drama|5|4|ro3 st3 sa2 ho1
Portrait of a Lady on Fire|2019|Romance,Drama|4|5|ro3 sl3 at2 st2 sa2 lo1
10 Things I Hate About You|1999|Romance,Comedy|5|4|ro2 fu2 ca2 wa1 cl1
Dilwale Dulhania Le Jayenge|1995|Romance,Drama|4|4|ro3 wa3 fu1 ho2 ep1
Spider-Man: Into the Spider-Verse|2018|Animation,Action|5|5|st3 ac2 wa2 fu2 ca2 ff2 ho2|verse:1
Spider-Man: Across the Spider-Verse|2023|Animation,Action|5|5|st3 ac3 wa1 fu1 ca2 ff2|verse:2
Spirited Away|2001|Animation,Fantasy|5|5|wd2 at2 ca2 wa1 ff2 st2 lo1
Princess Mononoke|1997|Animation,Fantasy|5|5|ep3 vi1 at2 st2 da1
Perfect Blue|1997|Animation,Thriller|4|5|mb3 sc2 tw2 da2 st1 lo1
Your Name|2016|Animation,Romance|5|5|ro3 mb1 sa1 st2 ca1 wa1
WALL-E|2008|Animation,Sci-fi|5|5|ro2 lo2 wa2 ff3 sr1 ho1
Coco|2017|Animation,Fantasy|5|5|wa3 sa1 ff3 ca1 st1
Fantastic Mr. Fox|2009|Animation,Comedy|5|5|dd3 fu2 st2 hs2 ff2 wa1
The Iron Giant|1999|Animation,Sci-fi|4|5|wa3 sa2 ff3 ca2 ho1
Puss in Boots: The Last Wish|2022|Animation,Comedy|5|5|st3 ac2 fu2 wa2 da1 ff2
Akira|1988|Animation,Sci-fi|4|4|st3 wd2 vi2 mb2 ep2 da1
Pan's Labyrinth|2006|Fantasy,Drama|5|5|da3 at2 sa2 ca2 vi1 wd1
The Lord of the Rings: The Fellowship of the Ring|2001|Fantasy,Action|5|5|ep3 ac2 wa2 ho2 at1|lotr:1
The Lord of the Rings: The Two Towers|2002|Fantasy,Action|5|5|ep3 ac3 wa1 ho2 at1|lotr:2
The Princess Bride|1987|Fantasy,Comedy,Romance|5|5|fu3 ro2 wa2 ff2 cl2
Stardust|2007|Fantasy,Romance|4|4|ro2 fu2 wa2 ff2 ho1
The Green Knight|2021|Fantasy,Drama|4|4|sl3 at3 st2 wd2 da1 lo1
Big Fish|2003|Fantasy,Drama|4|4|wa3 sa1 ho1 wd1 ro1
The Shape of Water|2017|Fantasy,Romance|5|4|ro3 st2 lo2 at2 wd2
Everything Is Illuminated|2005|Drama,Comedy|3|4|wa2 dd2 sa2 wd1
The Fall|2006|Fantasy,Drama|3|4|st3 wd2 sa2 ep1 ca1
Paprika|2006|Animation,Sci-fi|4|4|mb3 wd3 st3 tw1
Sinners|2025|Horror,Action|5|5|st3 at3 sc1 vi2 ep1 ro1
One Battle After Another|2025|Action,Thriller|5|5|te2 ac2 fu1 sr3 ep1 wa1
Weapons|2025|Horror,Thriller|5|4|sc3 tw3 te2 fu1 wd2`;
  const codes = Object.keys(TRAITS);
  const films = LINES.trim().split('\n').map((line, i) => {
    const [t, y, g, k, q, traits, series] = line.split('|');
    const v = new Float32Array(codes.length), tags = [];
    for (const x of traits.split(' ')) {
      const c = x.slice(0, 2), n = +x[2], j = codes.indexOf(c);
      if (j < 0 || !n) throw new Error('Bad trait ' + x + ' on ' + t);
      v[j] = n; tags.push([TRAITS[c], n]);
    }
    const f = { i, t, y: +y, g: g.split(','), k: +k / 5, q: +q / 5, v, tags };
    if (series) { const [s, n] = series.split(':'); f.s = s; f.n = +n; }
    return f;
  });
  root.TRAITS = TRAITS;
  root.SAMPLE_CATALOG = films;
})(typeof window === 'undefined' ? globalThis : window);
