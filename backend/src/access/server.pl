% Team: Liezel Anne Guim, Rechelle Casinto, Von Eiron Abion, Lorenz Felonia, Ivy Porcado
:- consult('rules.pl').

:- initialization(main, main).

main :-
    prompt(_, ''),
    loop.

loop :-
    read_term(user_input, Goal, [syntax_errors(fail)]),
    ( Goal == end_of_file -> true
    ; run_whitelisted(Goal, Result),
      ( Result == true -> writeln(yes) ; writeln(no) ),
      flush_output,
      loop
    ).

run_whitelisted(Goal, true) :-
    nonvar(Goal),
    functor(Goal, may_see, 3),
    !,
    catch(once(may_see_arg(Goal)), _, fail).
run_whitelisted(Goal, true) :-
    nonvar(Goal),
    functor(Goal, assertz, 1),
    arg(1, Goal, Fact),
    allowed_fact(Fact),
    !,
    catch(assertz(Fact), _, fail).
run_whitelisted(Goal, true) :-
    nonvar(Goal),
    functor(Goal, retractall, 1),
    arg(1, Goal, Pattern),
    allowed_fact(Pattern),
    !,
    catch(retractall(Pattern), _, fail).
run_whitelisted(_, false).

may_see_arg(Goal) :- arg(1, Goal, Asker), arg(2, Goal, Id), arg(3, Goal, Level), may_see(Asker, Id, Level).

allowed_fact(Fact) :-
    nonvar(Fact),
    functor(Fact, Name, Arity),
    allowed_fact_functor(Name, Arity).

allowed_fact_functor(owner, 1).
allowed_fact_functor(entry, 6).
allowed_fact_functor(grant, 3).
allowed_fact_functor(deny, 3).
allowed_fact_functor(release, 3).
allowed_fact_functor(today, 1).
allowed_fact_functor(death_triggered, 0).

