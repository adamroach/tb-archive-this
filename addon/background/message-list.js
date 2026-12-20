/** All messages of a messages.MessageList, which the API delivers in pages. */
export async function allMessages(list) {
  const messages = [...list.messages];
  while (list.id) {
    list = await browser.messages.continueList(list.id);
    messages.push(...list.messages);
  }
  return messages;
}
