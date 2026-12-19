Feature: Login

  Scenario: Registered user logs in
    Given a registered user
    When the user logs in with valid credentials
    Then the user sees the dashboard
