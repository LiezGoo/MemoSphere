% Team: Liezel Anne Guim, Rechelle Casinto, Von Eiron Abion, Lorenz Felonia, Ivy Porcado
:- dynamic owner/1.
:- dynamic entry/6.
:- dynamic grant/3.
:- dynamic deny/3.
:- dynamic release/3.
:- dynamic today/1.
:- dynamic death_triggered/0.

level_rank(existence, 1).
level_rank(summary, 2).
level_rank(full, 3).

may_see(Asker, _Id, _Level) :- owner(Asker), !.
may_see(Asker, Id, Level) :-
    death_triggered,
    entry(Id, _Type, Title, _Text, Tags, Mentions),
    level_rank(Level, RequestedRank),
    \+ denied(Asker, Id, RequestedRank, Title, Tags, Mentions),
    ( granted(Asker, Id, RequestedRank, Title, Tags, Mentions)
    ; released(Asker, Id, Level, Title)
    ),
    !.

granted(Asker, _Id, RequestedRank, Title, Tags, Mentions) :-
    grant(Asker, GrantedLevel, Selector),
    level_rank(GrantedLevel, GrantedRank),
    GrantedRank >= RequestedRank,
    selector_matches(Selector, Title, Tags, Mentions).

denied(Asker, _Id, RequestedRank, Title, Tags, Mentions) :-
    deny(Asker, DeniedLevel, Selector),
    level_rank(DeniedLevel, DeniedRank),
    DeniedRank =< RequestedRank,
    selector_matches(Selector, Title, Tags, Mentions).

released(Asker, _Id, full, Title) :-
    release(Asker, Title, ReleaseDate),
    today(CurrentDate),
    ReleaseDate @=< CurrentDate.

selector_matches(mentioning(Name), _Title, _Tags, Mentions) :- member(Name, Mentions).
selector_matches(tagged(Tag), _Title, Tags, _Mentions) :- member(Tag, Tags).
selector_matches(title(Title), Title, _Tags, _Mentions).

