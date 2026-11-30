# Traits kept on purpose

Pond is meant to be tested by turtle, so a few of its screens keep what real Apps get wrong or make hard. Each is listed here: the page, what it is, and what of turtle it shows. Do not "fix" one without moving what it shows somewhere else.

| Page | What | Shows |
|---|---|---|
| Onboarding | A drag turns the page only past 60% of the width; a fast short fling does not (`TURN_THRESHOLD` in `OnboardingScreen.kt`) | swipe distance and duration |
