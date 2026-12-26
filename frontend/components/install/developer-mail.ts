/** Opens the owner's mail program with the code and what to do with it. */
export function developerMail(snippet: string): string {
  const subject = "Please add our chatbot to the website";
  const body = `Hi,\n\nPlease paste this line just before </body> on every page of our website:\n\n${snippet}\n\nThank you!`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
