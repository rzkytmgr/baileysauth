---
layout: home

hero:
  name: baileysauth
  text: Baileys auth state in your database
  tagline: Keep WhatsApp sessions in MySQL, PostgreSQL, MongoDB or your own storage.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Migrate from 1.x or 2.x
      link: /migration

features:
  - title: Built for Baileys 7
    details: Every key type, including message-secret and lid-mapping, plus the optional list, listIds and clear key store methods.
  - title: Atomic batches
    details: Each key write is one transaction, and reads take one query per key type.
  - title: Many sessions, one table
    details: One adapter and its connection pool serve every WhatsApp login of your app.
  - title: Bring your own storage
    details: A small adapter contract, a conformance suite to test it, and a generic SQL layer.
---
