/* Runs before the page is drawn: says scripts are on, so the Menu and Search buttons show (and the plain Menu link for a
   browser without scripts does not) from the first moment. */
document.documentElement.className = document.documentElement.className.replace("no-js", "js");
