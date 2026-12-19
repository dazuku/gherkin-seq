Feature: Checkout

  Rule: Pay for an order

    Scenario: payment approved
      Given the shopper has a cart worth 40 EUR
      When the shopper pays by card
      And the bank approves the payment
      Then the order is confirmed

    Scenario: payment declined
      Given the shopper has a cart worth 40 EUR
      When the shopper pays by card
      And the bank declines the payment
      Then the shopper is asked for another card
