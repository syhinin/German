-- DeutschSprint: Germany-only (de-DE) cleanup — remove AT/CH/DACH specifics

-- 1. Replace formerly Austrian/Swiss built-in listening clips with pure de-DE clips
UPDATE listening_clips
SET accent = 'de-DE',
    voice_name = 'de-DE-Chirp3-HD-Despina',
    title = 'Wochenendplan in München',
    transcript_clean = 'Hallo! Am Samstag wollen wir eigentlich in die Berge fahren, aber ich habe gerade den Wetterbericht gesehen. Obwohl es am Vormittag noch sonnig sein soll, fängt es am Nachmittag wahrscheinlich zu regnen an. Deshalb bleiben wir vielleicht lieber in München und gehen in eine Ausstellung oder in ein Café.',
    transcript_reduced = 'Hi! Am Samstag woll’n wir eigentlich in die Berge fahr’n, aber ich hab grad den Wetterbericht g''sehen. Obwohl’s am Vormittag noch sonnig sein soll, fängt’s am Nachmittag wahrscheinlich an zu regnen. Deshalb bleib’n wir vielleicht lieber in München und geh’n in ’ne Ausstellung oder ins Café.',
    reductions_json = '[{"spoken":"woll’n / fahr’n","standard":"wollen / fahren","noteUk":"Типове розмовне скорочення закінчення -en у Німеччині"},{"spoken":"obwohl’s","standard":"obwohl es","noteUk":"Злиття займенника es зі сполучником у швидкому мовленні"},{"spoken":"’ne Ausstellung","standard":"eine Ausstellung","noteUk":"Ненаголошений артикль eine скорочується до ’ne"}]',
    questions_json = '[{"questionUk":"Який прогноз погоди на суботу після обіду?","options":["Буде сонячно цілий день","Імовірно почнеться дощ","Буде сильний снігопад"],"correctIndex":1,"explanationUk":"«...fängt es am Nachmittag wahrscheinlich zu regnen an»."},{"questionUk":"Який запасний план пропонує спікер?","options":["Залишитися в Мюнхені (виставка або кафе)","Поїхати поїздом у Гамбург","Працювати з дому"],"correctIndex":0,"explanationUk":"«Deshalb bleiben wir vielleicht lieber in München...»."}]'
WHERE id = 'lc-p0-at';

UPDATE listening_clips
SET accent = 'de-DE',
    voice_name = 'de-DE-Chirp3-HD-Charon',
    title = 'Pünktlichkeit und Pendeln mit der Bahn',
    transcript_clean = 'Guten Tag! In Deutschland verlassen sich viele Berufspendler auf den öffentlichen Nahverkehr. Obwohl die Züge nicht immer pünktlich sind, lohnt sich das Deutschlandticket für regelmäßige Fahrten sehr schnell. Wenn man oft zwischen größeren Städten unterwegs ist, kann man im Zug sogar konzentriert arbeiten, statt im Stau zu stehen.',
    transcript_reduced = 'Hallo! Bei uns verlassen sich viele Pendler auf den ÖPNV. Auch wenn die Züge nich immer pünktlich sin, rechnet sich das Deutschlandticket doch recht schnell. Wenn man oft zwischen größeren Städten unterwegs ist, lässt sich im Zug sogar gut arbeiten, statt im Stau festzuhängen.',
    reductions_json = '[{"spoken":"ÖPNV","standard":"öffentlicher Personennahverkehr","noteUk":"Стандартна німецька абревіатура для міського й регіонального транспорту"},{"spoken":"nich / sin","standard":"nicht / sind","noteUk":"Типове розмовне випадіння кінцевого -t / -d у Німеччині"},{"spoken":"rechnet sich","standard":"lohnt sich","noteUk":"Природний синонім до «окупається / вигідно»"}]',
    questions_json = '[{"questionUk":"Чому багатьом вигідне Deutschlandticket?","options":["Воно діє лише на вихідних","Воно швидко окупається при регулярних поїздках","Воно дає знижку в готелях"],"correctIndex":1,"explanationUk":"«...lohnt sich das Deutschlandticket für regelmäßige Fahrten sehr schnell»."},{"questionUk":"Яку перевагу поїзда згадує спікер?","options":["Можна зосереджено працювати замість стояння в заторі","Усі квитки безкоштовні","Поїзди ніколи не запізнюються"],"correctIndex":0,"explanationUk":"«...kann man im Zug sogar konzentriert arbeiten, statt im Stau zu stehen»."}]'
WHERE id = 'lc-p1-ch';

UPDATE listening_clips
SET accent = 'de-DE',
    voice_name = 'de-DE-Chirp3-HD-Fenrir',
    title = 'Nachhaltige Stadtplanung in Deutschland'
WHERE id = 'lc-p2-at';

-- 2. Normalize all listening clips to de-DE and Chirp 3 HD voices
UPDATE listening_clips
SET accent = 'de-DE'
WHERE accent != 'de-DE';

UPDATE listening_clips
SET voice_name = 'de-DE-Chirp3-HD-Aoede'
WHERE voice_name IN ('de-DE-KatjaNeural', 'de-AT-IngridNeural', 'de-CH-LeniNeural');

-- 3. Normalize user profiles to Germany Chirp 3 HD voice & Germany interests
UPDATE user_profile
SET tts_voice = 'de-DE-Chirp3-HD-Aoede'
WHERE tts_voice IN ('de-AT-IngridNeural', 'de-CH-LeniNeural', 'de-DE-KatjaNeural');

UPDATE user_profile
SET interests_json = REPLACE(interests_json, 'Alltag in DACH', 'Alltag in Deutschland')
WHERE interests_json LIKE '%DACH%';

-- 4. Normalize scenarios and podcasts to Germany (de-DE)
UPDATE scenarios
SET topic_tag = REPLACE(topic_tag, 'Alltag in DACH', 'Alltag in Deutschland')
WHERE topic_tag LIKE '%DACH%';

UPDATE daily_podcasts
SET accent = 'de-DE'
WHERE accent != 'de-DE';
