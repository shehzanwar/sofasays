/* Hand-tagged sample shows. Load after sample-catalog.js, which defines the trait codes.
   title | years | genres | known 1-5 | good 1-5 | traits | seasons | episodes | minutes each | ending | hook | stop | resolves
   ending: E finished, C cut short with no proper ending, O still going
   hook:   episodes before most people are in      stop: "season:episodes so far" when the best run ends early
   resolves: "yes" if the story is complete at that stop. Checked by hand, see docs/research/tv-stopping-points.md.
             Left out means not checked, which counts as no.
   Traits, known, good, hook and stop are judgement calls. Season and episode counts are from general knowledge:
   the real catalog replaces them with IMDb's episode file. */
(function (root) {
  const codes = Object.keys(root.TRAITS), LINES = `
Breaking Bad|2008-2013|Crime,Drama|5|5|te3 da3 cl2 tr1 vi1|5|62|47|E|3|
The Wire|2002-2008|Crime,Drama|5|5|tr3 ep2 sl2 sr1 da2|5|60|59|E|4|
The Sopranos|1999-2007|Crime,Drama|5|5|da2 dd2 vi1 lo1 ep1 fu1|6|86|55|E|2|
Better Call Saul|2015-2022|Crime,Drama|5|5|sl2 hs3 cl2 dd1 sa1|6|63|50|E|4|
Chernobyl|2019|Drama,Thriller|5|5|te3 da3 tr3 at2|1|5|65|E|1|
Band of Brothers|2001|Drama,Action|5|5|ep3 tr3 sa2 vi1 te1|1|10|60|E|2|
Fleabag|2016-2019|Comedy,Romance|5|5|fu3 sa2 cl2 lo2 ro1 dd1|2|12|27|E|1|
The Office|2005-2013|Comedy|5|4|fu3 dd3 wa2 si1|9|201|22|E|7|7:152|no
Parks and Recreation|2009-2015|Comedy|5|4|fu3 wa3 ho2 si2|7|125|22|E|7|
Brooklyn Nine-Nine|2013-2021|Comedy,Crime|5|4|fu3 wa2 si2 ff1|8|153|22|E|2|
Community|2009-2015|Comedy|5|4|fu3 cl3 wd1 wa1 si1|6|110|22|E|3|
30 Rock|2006-2013|Comedy|4|5|fu3 sr2 si3 cl2|7|138|22|E|5|
Arrested Development|2003-2019|Comedy|5|5|fu3 cl3 dd2 sr1|5|84|24|E|3|3:53|yes
The Good Place|2016-2020|Comedy,Fantasy|5|5|fu2 wa3 cl2 tw2 ho2|4|53|22|E|2|
Schitt's Creek|2015-2020|Comedy|5|4|fu2 wa3 dd1 ho1 ro1|6|80|22|E|8|
Veep|2012-2019|Comedy|4|5|fu3 sr3 cl2|7|65|28|E|2|
Barry|2018-2023|Comedy,Crime|5|5|fu2 da3 dd2 vi1 te2|4|32|30|E|2|
Atlanta|2016-2022|Comedy,Drama|4|5|wd2 sr2 dd2 st2 fu1|4|41|28|E|2|
What We Do in the Shadows|2019-2024|Comedy,Horror|5|5|fu3 si2 dd2 wa1 wd1|6|61|25|E|1|
Derry Girls|2018-2022|Comedy|4|5|fu3 ca2 wa2 si2|3|19|24|E|1|
Reservation Dogs|2021-2023|Comedy,Drama|3|5|fu1 wa3 ca3 sa1 wd1|3|28|27|E|2|
Severance|2022-|Sci-fi,Thriller|5|5|mb3 st3 te2 wd2 lo1 at2|2|19|50|O|2|
Dark|2017-2020|Sci-fi,Thriller|5|5|mb3 tw3 at3 da2 sl1|3|26|55|E|3|
Black Mirror|2011-|Sci-fi,Thriller|5|4|sr3 da2 tw2 mb1 cl1|7|33|60|O|1|
Lost|2004-2010|Drama,Sci-fi|5|4|tw3 ep2 te1 mb1 at1|6|121|43|E|1|
Twin Peaks|1990-2017|Crime,Horror|4|5|wd3 at3 sc1 dd1 st1|3|48|50|E|1|
True Detective|2014-|Crime,Thriller|5|5|da3 at3 sl2 te1 lo1|4|30|58|O|1|1:8|yes
The Leftovers|2014-2017|Drama,Fantasy|4|5|sa3 wd2 at2 mb1 lo1 ho1|3|28|55|E|4|
Station Eleven|2021|Drama,Sci-fi|4|5|ho2 sa2 wa2 at1 ep1|1|10|50|E|3|
The Haunting of Hill House|2018|Horror,Drama|5|5|sc3 sa3 at2 tw1|1|10|57|E|1|
Midnight Mass|2021|Horror,Drama|4|4|sc2 sl3 at2 sa2 da1|1|7|65|E|3|
Hannibal|2013-2015|Horror,Crime|4|5|da3 st3 go2 at3 te1|3|39|43|C|3|
Mindhunter|2017-2019|Crime,Thriller|5|5|da2 sl2 tr2 te2 cl1|2|19|50|C|2|
Stranger Things|2016-2025|Sci-fi,Horror|5|4|sc1 wa2 ca2 ac1 ep1 te1|5|42|60|E|1|
Game of Thrones|2011-2019|Fantasy,Drama|5|5|ep3 tw2 vi2 hs2 da1|8|73|57|E|3|6:60|no
The Last of Us|2023-|Horror,Drama|5|4|sa2 te2 da2 wa1 ep1 at1|2|16|55|O|1|
Succession|2018-2023|Drama,Comedy|5|5|sr3 fu2 hs3 cl2 da1|4|39|60|E|5|
The Americans|2013-2018|Thriller,Drama|4|5|te3 sl2 hs2 sa1 ro1|6|75|47|E|3|
Mad Men|2007-2015|Drama|5|5|st3 sl3 lo3 cl1 at1|7|92|47|E|4|
Dexter|2006-2013|Crime,Thriller|5|4|da2 te2 dd1 go1 tw1|8|96|53|E|1|4:48|no
Killing Eve|2018-2022|Thriller,Comedy|5|4|st3 te2 fu1 wd1 da1|4|32|42|E|1|2:16|no
The Walking Dead|2010-2022|Horror,Action|5|3|go3 te2 sc1 da2 ep1|11|177|45|E|1|5:67|no
Westworld|2016-2022|Sci-fi,Thriller|5|4|mb3 tw2 st2 vi1 cl1|4|36|60|C|3|1:10|no
Peaky Blinders|2013-2022|Crime,Drama|5|4|st3 vi2 hs2 da1 ep1|6|36|58|E|2|
Narcos|2015-2017|Crime,Drama|5|4|tr3 vi2 te2 ep1 ac1|3|30|50|E|1|
Ozark|2017-2022|Crime,Thriller|5|4|te3 da2 hs2 at1|4|44|60|E|2|
Squid Game|2021-2025|Thriller,Action|5|4|te3 vi2 sr2 st2 tw1|3|22|55|E|1|1:9|no
Andor|2022-2025|Sci-fi,Action|5|5|te2 ep2 sr2 sl1 hs1 ho1|2|24|45|E|3|
Battlestar Galactica|2004-2009|Sci-fi,Drama|4|5|ep3 te2 da2 ac1|4|76|44|E|2|
The Expanse|2015-2022|Sci-fi,Action|4|5|ep3 cl2 ac1 te1 hs1|6|62|45|E|4|
Firefly|2002-2003|Sci-fi,Action|4|5|fu2 wa2 ac1 cl1|1|14|43|C|2|
Watchmen|2019|Sci-fi,Action|4|5|st2 tw2 sr2 wd1 mb1|1|9|57|E|2|
Avatar: The Last Airbender|2005-2008|Animation,Fantasy|5|5|ff3 wa2 ep2 ca2 ac2 fu1|3|61|23|E|5|
Arcane|2021-2024|Animation,Action|5|5|st3 ep2 sa2 ac2 da1|2|18|41|E|2|
BoJack Horseman|2014-2020|Animation,Comedy|5|5|sa3 fu2 sr2 lo2 dd1|6|77|25|E|7|
Cowboy Bebop|1998-1999|Animation,Sci-fi|5|5|st3 lo2 ac2 dd1 sa1|1|26|24|E|2|
Death Note|2006-2007|Animation,Thriller|5|4|cl3 te3 hs3 da2 tw1|1|37|23|E|1|
Fullmetal Alchemist: Brotherhood|2009-2010|Animation,Fantasy|5|5|ep3 ac2 wa1 sa1 ca1 fu1|1|64|24|E|4|
Samurai Champloo|2004-2005|Animation,Action|4|4|st3 ac3 fu2 lo1 dd1|1|26|24|E|1|
Monster|2004-2005|Animation,Thriller|4|5|te3 da3 sl3 tw2 hs1|1|74|24|E|4|
Gravity Falls|2012-2016|Animation,Comedy|4|5|fu2 ff3 wd2 ca2 wa2|2|40|23|E|2|
Over the Garden Wall|2014|Animation,Fantasy|4|5|at3 wd2 ff2 wa1 lo1|1|10|11|E|1|
Normal People|2020|Romance,Drama|5|5|ro3 lo2 sl1 sa2 ca1|1|12|29|E|1|
One Day|2024|Romance,Drama|4|4|ro3 sa3 wa1 ca1|1|14|30|E|2|
Pride and Prejudice|1995|Romance,Drama|4|5|ro3 wa2 cl2 dd1|1|6|55|E|1|
Jane the Virgin|2014-2019|Romance,Comedy|4|4|ro2 fu2 wa3 tw2 si1|5|100|42|E|1|
Crash Landing on You|2019-2020|Romance,Comedy|5|5|ro3 wa2 fu2 ep1 sa1|1|16|80|E|1|
Lovesick|2014-2018|Romance,Comedy|3|4|ro2 fu2 wa2 lo1 cl1|3|22|25|E|2|
Catastrophe|2015-2019|Romance,Comedy|4|5|ro2 fu3 dd2 sa1 tr1|4|24|25|E|1|
Sherlock|2010-2017|Crime,Thriller|5|4|cl3 te2 st2 fu1 tw1|4|13|88|E|1|2:6|no
Broadchurch|2013-2017|Crime,Drama|4|4|sa2 te2 at2 tw1|3|24|48|E|1|1:8|yes
The Queen's Gambit|2020|Drama|5|5|st2 cl2 lo1 ho1 ca1|1|7|56|E|1|
Mare of Easttown|2021|Crime,Drama|5|5|sa2 te2 tr1 tw2 at1|1|7|60|E|1|
Unbelievable|2019|Crime,Drama|4|5|tr3 sa2 te2 ho1|1|8|50|E|1|
Ripley|2024|Crime,Thriller|4|4|st3 sl3 te2 hs2 at2|1|8|55|E|2|
Buffy the Vampire Slayer|1997-2003|Fantasy,Horror|5|5|fu2 ac2 ca3 wa1 cl1|7|144|43|E|12|
Penny Dreadful|2014-2016|Horror,Fantasy|4|4|at3 da2 sc1 st2 ro1|3|27|52|E|3|
Marianne|2019|Horror|3|4|sc3 fu1 da1 at1|1|8|50|C|1|
Kingdom|2019-2020|Horror,Action|4|5|te3 ac2 ep2 go2 sr1|2|12|48|C|1|
Banshee|2013-2016|Action,Crime|3|4|ac3 vi3 st1 ro1|4|38|52|E|2|
Warrior|2019-2023|Action,Crime|3|4|ac3 st2 vi2 hs1|3|30|50|C|2|
Daredevil|2015-2018|Action,Crime|5|4|ac3 vi2 da2 te1|3|39|53|E|2|
Justified|2010-2015|Action,Crime|4|5|cl2 fu1 ac1 st1 dd2 hs1|6|78|42|E|3|
Sacred Games|2018-2019|Crime,Thriller|4|4|te2 vi2 ep2 da1 hs1|2|16|50|C|2|
His Dark Materials|2019-2022|Fantasy,Drama|4|4|ep2 ca2 at1 ff1 wd1|3|23|57|E|3|
Pushing Daisies|2007-2009|Fantasy,Comedy|3|4|si2 ro2 st3 wa2 wd1 fu1|2|22|43|C|1|
The Sandman|2022-2025|Fantasy,Drama|4|4|at3 st2 wd2 da1 ep1|2|23|50|E|3|
The Dark Crystal: Age of Resistance|2019|Fantasy,Action|3|4|ep2 st2 wd1 at2 ff1|1|10|53|C|2|`;
  root.SAMPLE_TV = LINES.trim().split('\n').map((line, i) => {
    const p = line.split('|'); if (p.length < 12 || p.length > 13 || ![undefined, 'yes', 'no'].includes(p[12])) throw new Error('Bad line: ' + line);
    const [t, years, g, k, q, traits, seasons, eps, mins, end, hook, stop, resolves] = p, v = new Float32Array(codes.length), tags = [];
    for (const x of traits.split(' ')) { const j = codes.indexOf(x.slice(0, 2)), n = +x[2]; if (j < 0 || !n) throw new Error('Bad trait ' + x + ' on ' + t); v[j] = n; tags.push([root.TRAITS[codes[j]], n]); }
    const s = { i, t, y: +years.slice(0, 4), years: years.replace('-', '–'), g: g.split(','), k: +k / 5, q: +q / 5, v, tags, seasons: +seasons, eps: +eps, mins: +mins, end, hook: +hook };
    if (stop) { const [a, b] = stop.split(':'); s.stop = +a; s.stopEps = +b; s.stopResolves = resolves === 'yes'; }
    return s;
  });
})(typeof window === 'undefined' ? globalThis : window);
