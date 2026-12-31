export const readyToPublishFields = {
  article: 'readyToPublish',
  project: 'indexPage',
};

export function createPublicationDuplicateAction(originalAction) {
  function PublicationDuplicateAction(props) {
    return originalAction({
      ...props,
      mapDocument: (document) => ({
        ...(props.mapDocument ? props.mapDocument(document) : document),
        [readyToPublishFields[document._type]]: false,
      }),
    });
  }

  PublicationDuplicateAction.action = originalAction.action;
  return PublicationDuplicateAction;
}
