import { endpoints } from "@/config/endpoints"
import { safeFetch } from "@/lib/fetch"

// CRUD e azioni extra
export async function getParticipantsByEvent(eventId) {
  return safeFetch(endpoints.admin.getParticipantsByEvent, 'POST', { eventId })
}

// The backend looks a participant up inside its event: pass `eventId` (without it the call is refused).
export async function getParticipantById(participantId, eventId) {
  return safeFetch(endpoints.admin.getParticipantById, 'POST', { participantId, ...(eventId ? { eventId } : {}) })
}

export async function createParticipant(participantData) {
  if (!participantData.event_id) {
    throw new Error("event_id mancante nella creazione partecipante");
  }

  return safeFetch(endpoints.admin.createParticipant, 'POST', participantData);
}
export async function updateParticipant(participantId, participantData) {
  
  return safeFetch(endpoints.admin.updateParticipant, 'PUT', {
    participantId,
    ...participantData,
  })
}

export async function deleteParticipant(participantId, data = {}) {
  return safeFetch(endpoints.admin.deleteParticipant, 'DELETE', {
    participantId,
    ...data,
  });
}
export async function sendLocationToParticipant({ eventId, participantId, message }) {
  return safeFetch(endpoints.admin.sendLocation, 'POST', {
    eventId,
    participantId,
    ...(message != null ? { message } : {}),
  });
}
export async function startSendLocationJobService({ eventId, message }) {
  return safeFetch(endpoints.admin.sendLocationToAll, 'POST', {
    eventId,
    ...(message != null ? { message } : {}),
  });
}
export async function sendTicketToParticipant(participantId, eventId) {
  if (!participantId || !eventId) {
    throw new Error("participantId o eventId mancante per invio ticket");
  }

  return safeFetch(endpoints.admin.sendTicket, 'POST', {
    participantId,
    eventId
  });
}

export async function sendOmaggioEmailsService(eventId, entryTime, options = {}) {
  if (!eventId) {
    throw new Error("eventId mancante per invio email omaggi");
  }
  const { participantId = null, skipAlreadySent = true } = options || {}
  return safeFetch(endpoints.admin.sendOmaggioEmails, 'POST', {
    eventId,
    entryTime,
    participantId,
    skipAlreadySent,
  });
}

// Background send to everyone: the server answers with the job to follow.
export async function startTicketJobService({ eventId, participantIds }) {
  return safeFetch(endpoints.admin.sendTicket, 'POST', { event_id: eventId, background: true, participantIds });
}

export async function startOmaggioJobService({ eventId, entryTime }) {
  return safeFetch(endpoints.admin.sendOmaggioEmails, 'POST', { event_id: eventId, background: true, entryTime, skipAlreadySent: true });
}
