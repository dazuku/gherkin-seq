Feature: Shopping cart

  Background:
    Given the shopper is signed in
    And the shopper opens the cart

  Scenario: Add an item
    When the shopper adds "trail shoes" to the cart
    Then the cart count is 1

  Scenario: Remove the last item
    Given the cart contains "trail shoes"
    When the shopper removes "trail shoes" from the cart
    Then the cart count is 0
    But the cart is not deleted
